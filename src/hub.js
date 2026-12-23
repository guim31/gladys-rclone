// -----------------------------------------------------------------------------
// The rclone hub: the remote control read on a timer of the container (the
// interval chosen in the configuration, every 10 seconds while a job runs);
// the states of the added devices published when they change, the scene
// events fired when a job ends, and the views the widget and the scene action
// read.
//
// Jobs. rclone makes a job of every call, reads included, and forgets a
// finished one after a minute. The hub follows:
//   - the copies and syncs started from Gladys (their id is known);
//   - the jobs started elsewhere (rclone GUI, a script) that are still running
//     when a read sees them: a call of another client that ended already is
//     not work worth announcing.
// While one runs, rclone is read every 10 seconds, so its end is seen before
// rclone forgets it. A job started elsewhere that ends without transferring,
// checking or deleting anything (a long listing, an "about") is not announced.
//
// Remotes. Their space (operations/about) asks the storage itself, a cloud
// API for most: read every 30 minutes, after a job ends, and on "Search".
//
// Gladys never polls these devices (should_poll: false): the interval goes up
// to 5 minutes, and drops to 10 seconds while a job runs.
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import {
  buildRemoteDevice,
  buildServerDevice,
  remoteIds,
  remoteValues,
  serverIds,
  serverValues,
} from './devices.js';
import { ERROR_KINDS, OWN_GROUP, RcloneClient, RcloneError } from './rclone/client.js';
import { hostOf, normalizeConfig } from './config.js';
import { ProblemLog } from './problems.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CONNECTION_TEXT,
  ERROR_TEXT,
  JOB_TEXT,
  NAME_TEXT,
  REPORT_TEXT,
  RESTARTED_TEXT,
  formatBytes,
  formatTime,
  pick,
  withDetail,
} from './texts.js';

const logger = createLogger({ name: 'rclone-hub' });

export const WIDGET_KEY = 'rclone';

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  SUCCEEDED: 'job_succeeded',
  FAILED: 'job_failed',
});

export const HUB_TIMINGS = {
  // While a job runs: its end, read this often (rclone forgets it after 60 s).
  activePollMs: 10_000,
  // The space of the remotes asks their storage: this often at most.
  aboutEveryMs: 30 * 60_000,
  // An unchanged value is sent again this often: Gladys shows "no recent
  // value" after 48 hours.
  heartbeatMs: 12 * 3600_000,
};

const MAX_TRANSPORTS_PER_REQUEST = 100;

/** A job is known by the run of rclone (executeId) and its id in that run. */
const jobKey = (executeId, id) => `${executeId ?? '-'}/${id}`;

/** A job that moved files: worth announcing even when started elsewhere. */
const didWork = (stats) =>
  Boolean(
    stats && (stats.transfers || stats.checks || stats.deletes || stats.renames || stats.errors),
  );

export class RcloneHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {Function} [options.request] HTTP seam (src/rclone/client.js)
   * @param {boolean} [options.timers] the reading timer (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, request, timers = true, timings, now }) {
    this.gladys = gladys;
    this.request = request;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    // Defaults until start(): a handler reached after a failed start still
    // answers with a readable message.
    this.config = normalizeConfig({});
    this.client = null;
    this.signature = null;
    this.reset();
    /** @type {Set<string>} transfers being started: one start at a time each */
    this.starting = new Set();
    this.transports = new Map();
    this.connection = null;
    this.discovered = null;
    this.pollTimer = null;
    this.stopped = false;
    // What fails again at every cycle (Gladys refusing, the reading loop):
    // one line when it starts, one when it ends.
    this.problems = new ProblemLog(logger);
  }

  /**
   * Forget what was read from rclone. Another server: everything. The same
   * server with other credentials: the jobs followed stay, the run of rclone
   * (executeId) tells whether they are still there.
   */
  reset({ keepJobs = false } = {}) {
    if (!keepJobs) {
      this.executeId = null;
      /** @type {Map<string, object>} the jobs followed, by run and id (jobKey) */
      this.jobs = new Map();
      this.lastJob = null;
    }
    this.version = null;
    this.stats = null;
    /** @type {Map<string, { name: string, space: object|null, failed: boolean }>} */
    this.remotes = new Map();
    this.remotesAt = 0;
    this.aboutDue = true;
    /** @type {Set<number>} calls of other clients, seen ended: not work */
    this.ignored = new Set();
    this.readAt = 0;
    this.error = null;
    this.polling = null;
    this.widgetKey = null;
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.gladys.forgetPublishedStates?.();
    this.transports.clear();
    this.connection = null;
    this.discovered = null;
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    const languageChanged = this.signature !== null && this.config.language !== config.language;
    const previousUrl = this.signature !== null ? this.config.url : null;
    this.config = config;
    const signature = JSON.stringify([config.url, config.username, config.password]);
    if (signature !== this.signature) {
      this.signature = signature;
      this.client = config.url
        ? new RcloneClient({
            url: config.url,
            username: config.username,
            password: config.password,
            request: this.request,
          })
        : null;
      // The same rclone may answer at a new address (a name for an IP): the
      // jobs followed stay, checked against the run read at the next read.
      const moved = previousUrl !== null && previousUrl !== config.url;
      this.reset({ keepJobs: previousUrl !== null });
      if (moved) {
        for (const job of this.jobs.values()) {
          job.moved = true;
        }
      }
    }
    if (languageChanged) {
      this.discovered = null; // new names for the Discovery tab
    }
    try {
      if (this.client) {
        await this.pollNow({ publish: true, about: true });
      } else {
        await this.afterChanges(true, { publish: true });
      }
    } finally {
      this.schedulePoll();
    }
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    await (this.polling ?? Promise.resolve()).catch(() => {});
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (!this.timersEnabled || this.stopped || !this.client) {
      return;
    }
    const delay = this.jobs.size > 0 ? this.timings.activePollMs : this.config.pollIntervalMs;
    this.pollTimer = setTimeout(async () => {
      try {
        await this.pollNow();
        this.problems.recover('poll', 'Reading rclone works again');
      } catch (err) {
        this.problems.fail('poll', `Poll failed: ${err.message}`, 'error');
      }
      this.schedulePoll();
    }, delay);
  }

  // --- Reading rclone ------------------------------------------------------------

  /** Read rclone now and publish what changed. */
  async pollNow({ publish = false, about = false } = {}) {
    const changed = await this.poll({ about });
    await this.afterChanges(changed, { publish });
  }

  /**
   * Read rclone and apply what changed. Concurrent calls share the read.
   * @returns {Promise<boolean>} whether the widget shows something new
   */
  poll({ about = false } = {}) {
    if (!this.client) {
      return Promise.resolve(false);
    }
    if (about) {
      this.aboutDue = true;
    }
    if (!this.polling) {
      const polling = this.read(this.client).finally(() => {
        // A read of a previous client must not drop the promise of the current one.
        if (this.polling === polling) {
          this.polling = null;
        }
      });
      this.polling = polling;
    }
    return this.polling;
  }

  async read(client) {
    let result;
    try {
      result = await this.fetch(client);
    } catch (err) {
      // The space is read again with the next read that works.
      this.aboutDue = true;
      if (!(err instanceof RcloneError)) {
        throw err;
      }
      return client === this.client && this.applyFailure(err);
    }
    return client === this.client && this.applySuccess(result);
  }

  /** Everything rclone says, and the end of the jobs followed. */
  async fetch(client) {
    // The jobs followed before job/list: one started during this read is
    // judged by the next one, against a list that knows it.
    const followed = [...this.jobs.values()];
    const list = await client.jobList();
    const restarted =
      this.executeId !== null && list.executeId !== null && list.executeId !== this.executeId;
    if (restarted) {
      // Job ids start again at 1: the ids of the previous run mean nothing.
      client.ownIds.clear();
    }
    const version = this.version === null || restarted ? await client.version() : this.version;
    const stats = await client.stats();

    // Jobs of other clients running now: followed if still running when asked.
    const started = [];
    const ignored = [];
    for (const id of list.runningIds ?? []) {
      if (
        client.ownIds.has(id) ||
        this.isFollowed(list.executeId, id) ||
        (!restarted && this.ignored.has(id)) ||
        ignored.includes(id)
      ) {
        continue;
      }
      const status = await client.jobStatus(id);
      // One of our calls abandoned after a timeout runs in the group "gladys".
      if (status && !status.finished && status.group !== OWN_GROUP) {
        started.push({ id, startTime: status.startTime });
      } else {
        ignored.push(id);
      }
    }

    // The jobs followed that ended. A job of a previous run of rclone (it
    // restarted) is lost; one started since then is of this run.
    const running = list.runningIds ? new Set(list.runningIds) : null;
    const ended = [];
    for (const job of followed) {
      if (job.executeId && list.executeId && job.executeId !== list.executeId) {
        // Another run: rclone restarted, or the address now reaches another rclone.
        ended.push({ job, lost: job.moved ? 'moved' : 'restarted' });
        continue;
      }
      delete job.moved;
      if (running?.has(job.id)) {
        continue;
      }
      const status = await client.jobStatus(job.id);
      if (!status) {
        ended.push({ job, lost: 'expired' });
        continue;
      }
      if (!status.finished) {
        continue;
      }
      const jobStats = await client.stats(status.group ?? `job/${job.id}`);
      ended.push({ job, status, stats: jobStats });
    }

    // The space of the remotes, when due. It never fails the read: the end
    // of the jobs above must be announced whatever a storage does.
    let remotes = null;
    const now = this.now();
    if (
      this.aboutDue ||
      restarted ||
      ended.length > 0 ||
      now - this.remotesAt >= this.timings.aboutEveryMs
    ) {
      this.aboutDue = false;
      remotes = await this.readRemotes(client);
    }
    return { list, restarted, version, stats, started, ignored, ended, remotes, now };
  }

  /**
   * The space of every remote, asked to the storages at once. A remote that
   * fails (a cloud down or slow, a token expired) fails alone; null when the
   * list of remotes is unreadable (read again next time).
   */
  async readRemotes(client) {
    let names;
    try {
      names = await client.remotes();
    } catch (err) {
      if (!(err instanceof RcloneError)) {
        throw err;
      }
      logger.debug(`Remotes unreadable: ${err.message}`);
      this.aboutDue = true;
      return null;
    }
    const remotes = await Promise.all(
      names.map(async (name) => {
        try {
          const about = await client.about(name);
          return { name, space: about.supported ? about : null, failed: false };
        } catch (err) {
          if (!(err instanceof RcloneError)) {
            throw err;
          }
          const detail = err.detail ?? err.message;
          logger.debug(`Space of ${name} unreadable: ${detail}`);
          return { name, space: null, failed: true, detail, error: err };
        }
      }),
    );
    // Every remote refused at the door (not a slow cloud): rclone itself
    // went away during the read.
    if (
      remotes.length > 0 &&
      remotes.every(
        (remote) =>
          remote.error?.kind === ERROR_KINDS.UNREACHABLE && remote.error.code !== 'ETIMEDOUT',
      )
    ) {
      throw remotes[0].error;
    }
    return remotes;
  }

  async applySuccess({ list, restarted, version, stats, started, ignored, ended, remotes, now }) {
    if (this.error) {
      logger.info('rclone answers again');
    }
    if (this.readAt === 0) {
      logger.info(`rclone ${version} (${hostOf(this.config.url)})`);
    } else if (restarted) {
      logger.info(`rclone restarted (${version})`);
    }
    this.error = null;
    this.readAt = now;
    this.version = version;
    this.executeId = list.executeId;
    this.stats = stats;

    if (restarted) {
      this.ignored.clear();
    }
    const present = new Set(list.jobIds);
    for (const id of this.ignored) {
      if (!present.has(id)) {
        this.ignored.delete(id);
      }
    }
    for (const id of ignored) {
      this.ignored.add(id);
    }
    for (const { job, ...end } of ended) {
      this.jobs.delete(jobKey(job.executeId, job.id));
      await this.announce(job, end);
    }
    for (const { id, startTime } of started) {
      const key = jobKey(list.executeId, id);
      // A start of Gladys whose answer came after this read is recorded already.
      if (!this.isFollowed(list.executeId, id)) {
        logger.debug(`rclone job ${id} started elsewhere, followed`);
        this.jobs.set(key, {
          id,
          executeId: list.executeId,
          slot: null,
          name: `${pick(NAME_TEXT.job, this.config.language)} ${id}`,
          mode: null,
          source: '',
          destination: '',
          startedAt: startTime ?? now,
        });
      }
    }
    if (remotes) {
      this.remotesAt = now;
      const next = new Map();
      for (const remote of remotes) {
        const previous = this.remotes.get(remote.name);
        if (remote.failed && previous?.failed === false) {
          logger.warn(`Space of ${remote.name} unreadable: ${remote.detail}`);
        } else if (!remote.failed && previous?.failed) {
          logger.info(`Space of ${remote.name} readable again`);
        }
        next.set(remote.name, {
          name: remote.name,
          // A remote that fails keeps its last space: its device stays proposed.
          space: remote.failed ? (previous?.space ?? null) : remote.space,
          failed: remote.failed,
        });
      }
      this.remotes = next;
    }
    await this.publishStates();
    return this.widgetChanged();
  }

  applyFailure(err) {
    const wasError = this.error?.kind;
    this.error = { kind: err.kind, message: err.message };
    this.readAt = this.now();
    if (wasError !== err.kind) {
      logger.warn(`rclone: ${err.message}`);
    }
    return this.widgetChanged();
  }

  /** Whether job `id` of run `executeId` is followed (a run unknown matches any). */
  isFollowed(executeId, id) {
    return [...this.jobs.values()].some(
      (job) => job.id === id && (!job.executeId || !executeId || job.executeId === executeId),
    );
  }

  /** Whether what the widget shows changed since it was last asked to refresh. */
  widgetChanged() {
    const key = JSON.stringify([
      // The buttons follow the transfers of the configuration: a copy turned
      // into a sync must ask for a confirmation at once.
      this.config.transfers,
      this.config.allowSync,
      this.config.language,
      this.error?.kind ?? null,
      this.jobs.size,
      this.stats?.transferring ?? 0,
      Math.round((this.stats?.speed ?? 0) / 1e5),
      this.lastJob,
      [...this.remotes.values()].map((remote) => [remote.name, remote.space?.free ?? null]),
    ]);
    if (key === this.widgetKey) {
      return false;
    }
    this.widgetKey = key;
    return true;
  }

  /** Fire the scene event of a job that ended (nothing for one forgotten). */
  async announce(job, { status, stats, lost }) {
    const language = this.config.language;
    if (lost === 'moved') {
      logger.debug(`${job.name}: not on the rclone of the new address any more`);
      return;
    }
    if (lost === 'expired') {
      // Only when rclone could not be read for a minute while the job ended.
      logger.info(`${job.name}: ended while rclone was not read, result unknown`);
      return;
    }
    const success = !lost && status.success;
    if (lost && job.slot === null) {
      // A job of another client lost to a restart: maybe a listing, or nothing at all.
      logger.debug(`rclone job ${job.id} lost (${lost}): not announced`);
      return;
    }
    if (!lost && job.slot === null && !didWork(stats)) {
      logger.debug(`rclone job ${job.id} ended without transferring anything: not announced`);
      return;
    }
    const end = status?.endTime ?? this.now();
    const durationS = lost
      ? Math.max(0, (this.now() - job.startedAt) / 1000)
      : (status.durationS ?? 0);
    const data = {
      transfer: job.slot ?? 'other',
      name: job.name,
      mode: job.mode ?? '',
      source: job.source,
      destination: job.destination,
      duration_seconds: Math.round(durationS),
    };
    this.lastJob = { success, at: end, name: job.name, slot: job.slot };
    if (success) {
      logger.info(`${job.name}: done`);
      await this.fire(TRIGGERS.SUCCEEDED, {
        ...data,
        files: stats?.transfers ?? 0,
        size: formatBytes(stats?.bytes ?? 0),
      });
      return;
    }
    const message = lost
      ? pick(RESTARTED_TEXT, language)
      : status.error || stats?.lastError || pick(ERROR_TEXT[ERROR_KINDS.RCLONE], language);
    logger.info(`${job.name}: failed (${message})`);
    await this.fire(TRIGGERS.FAILED, { ...data, message, errors: stats?.errors ?? 0 });
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
    } catch (err) {
      logger.warn(`Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Publishing to Gladys ----------------------------------------------------------

  isCreated(externalId) {
    return (this.gladys.devices ?? []).some((device) => device.external_id === externalId);
  }

  discoveredDevices() {
    const language = this.config.language;
    if (!this.client || this.readAt === 0 || this.error || !this.stats) {
      return null; // nothing read: keep the list Gladys has
    }
    return [
      buildServerDevice(this.gladys, language),
      ...[...this.remotes.values()]
        .map((remote) => buildRemoteDevice(this.gladys, remote, language))
        .filter(Boolean),
    ];
  }

  /** Publish the Discovery list when it changed (a remote added…). */
  async publishDevices({ force = false } = {}) {
    const devices = this.discoveredDevices() ?? (this.client ? null : []);
    if (devices === null) {
      return;
    }
    const key = JSON.stringify(devices);
    if (!force && key === this.discovered) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discovered = key;
      this.problems.recover('discovered', 'Discovered devices accepted again');
    } catch (err) {
      this.problems.fail('discovered', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read rclone and the remotes, publish the list again. */
  async rediscover() {
    await this.poll({ about: true });
    await this.afterChanges(true, { publish: true });
  }

  /**
   * The user added (or updated) a device: its states sent before were dropped
   * by Gladys, and a device deleted then added again needs its badge.
   */
  async onDeviceCreated(device) {
    this.gladys.forgetPublishedStates?.(device.external_id);
    this.transports.delete(device.external_id);
    await this.publishStates();
    await this.publishTransports();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  /** Gladys asks for a refresh (onPoll, only if it polls anyway). */
  async pollDevice() {
    await this.pollNow();
  }

  /** The name of the last job in `language` ("Transfer 2" / "Transfert 2"). */
  lastJobName(language = this.config.language) {
    const transfer = this.config.transfers.find((item) => item.slot === this.lastJob?.slot);
    return transfer ? this.transferName(transfer, language) : this.lastJob.name;
  }

  lastJobText() {
    const language = this.config.language;
    if (!this.lastJob) {
      return pick(JOB_TEXT.none, language);
    }
    const state = pick(JOB_TEXT[this.lastJob.success ? 'succeeded' : 'failed'], language);
    return `${state} · ${formatTime(this.lastJob.at, language)} · ${this.lastJobName()}`;
  }

  /**
   * The states of the added devices. The SDK skips the values Gladys already
   * has (and sends an unchanged one again after `heartbeatMs`).
   */
  async publishStates() {
    if (this.readAt === 0 || this.error || !this.stats) {
      return;
    }
    const states = [];
    if (this.isCreated(serverIds(this.gladys).device)) {
      const values = serverValues(this.gladys, {
        stats: this.stats,
        runningJobs: this.jobs.size,
        lastJobText: this.lastJobText(),
      });
      for (const { key: _key, ...state } of values) {
        states.push(state);
      }
    }
    for (const remote of this.remotes.values()) {
      if (!remote.failed && this.isCreated(remoteIds(this.gladys, remote.name).device)) {
        for (const { key: _key, ...state } of remoteValues(this.gladys, remote)) {
          states.push(state);
        }
      }
    }
    if (states.length === 0) {
      return;
    }
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.problems.recover('states', 'States accepted again');
    } catch (err) {
      this.problems.fail('states', `States refused: ${err.message}`);
    }
  }

  async afterChanges(widgetChanged, { publish = false } = {}) {
    await this.publishDevices({ force: publish });
    await this.publishTransports();
    await this.publishConnectionStatus();
    if (widgetChanged) {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  /** The badge of the added devices: local, or unreachable. */
  async publishTransports() {
    if (!this.client || this.readAt === 0) {
      return;
    }
    const entries = [];
    const badges = [
      [serverIds(this.gladys).device, !this.error],
      ...[...this.remotes.values()].map((remote) => [
        remoteIds(this.gladys, remote.name).device,
        !this.error && !remote.failed,
      ]),
    ];
    for (const [externalId, reachable] of badges) {
      const transport = reachable ? DEVICE_TRANSPORTS.LOCAL : DEVICE_TRANSPORTS.UNREACHABLE;
      if (this.isCreated(externalId) && this.transports.get(externalId) !== transport) {
        entries.push({ external_id: externalId, transport });
      }
    }
    for (let at = 0; at < entries.length; at += MAX_TRANSPORTS_PER_REQUEST) {
      const batch = entries.slice(at, at + MAX_TRANSPORTS_PER_REQUEST);
      try {
        await this.gladys.publishTransports(batch);
        for (const entry of batch) {
          this.transports.set(entry.external_id, entry.transport);
        }
        this.problems.recover('transports', 'Transports accepted again');
      } catch (err) {
        this.problems.fail('transports', `Transports refused: ${err.message}`);
      }
    }
  }

  /** The status under the integration name. */
  connectionStatus() {
    if (!this.config.urlTyped) {
      return { connected: false, message: CONNECTION_TEXT.noUrl };
    }
    if (!this.config.url) {
      return { connected: false, message: CONNECTION_TEXT.invalidUrl };
    }
    if (this.error) {
      return { connected: false, message: ERROR_TEXT[this.error.kind] };
    }
    return { connected: true };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.problems.recover('connection', 'Connection status accepted again');
    } catch (err) {
      this.problems.fail('connection', `Connection status refused: ${err.message}`);
    }
  }

  // --- Commands (scene action, widget, report) ------------------------------------------

  /** The name of a transfer: its own, or "Transfer 2" in `language`. */
  transferName(transfer, language = this.config.language) {
    return transfer.name ?? `${pick(NAME_TEXT.transfer, language)} ${transfer.slot}`;
  }

  /**
   * The transfers a button can start: a source and a destination, and a sync
   * only when allowed.
   */
  startableTransfers() {
    return this.config.transfers.filter(
      (transfer) => transfer.configured && (transfer.mode !== 'sync' || this.config.allowSync),
    );
  }

  /**
   * Start transfer 1, 2 or 3 of the configuration in the background; its end
   * fires "A job succeeds" or "A job fails".
   * @param {string} slot
   * @param {{ mode?: 'copy'|'sync' }} [expected] the mode a widget button showed
   * @returns {Promise<{ id: number, name: string, transfer: object }>}
   */
  async startTransfer(slot, { mode } = {}) {
    const transfer = this.config.transfers.find((item) => item.slot === String(slot));
    if (!transfer) {
      throw new ActionFailure(ACTION_TEXT.unknownTransfer);
    }
    if (mode && transfer.mode !== mode) {
      throw new ActionFailure(ACTION_TEXT.changed);
    }
    if (!transfer.configured) {
      throw new ActionFailure(ACTION_TEXT.notConfigured);
    }
    if (transfer.mode === 'sync' && !this.config.allowSync) {
      throw new ActionFailure(ACTION_TEXT.syncDisabled);
    }
    if (!this.client) {
      throw new ActionFailure(this.connectionStatus().message);
    }
    // Checked and reserved before the first await: two starts at once (a
    // scene and a tap) never run the same transfer twice.
    if (
      this.starting.has(transfer.slot) ||
      [...this.jobs.values()].some((job) => job.slot === transfer.slot)
    ) {
      throw new ActionFailure(ACTION_TEXT.alreadyRunning);
    }
    this.starting.add(transfer.slot);
    let job;
    try {
      job = await this.client.start(transfer.mode, transfer.source, transfer.destination);
    } catch (err) {
      if (err instanceof RcloneError) {
        throw new ActionFailure(
          withDetail(ERROR_TEXT[err.kind], err.kind === ERROR_KINDS.RCLONE ? err.detail : ''),
        );
      }
      throw err;
    } finally {
      this.starting.delete(transfer.slot);
    }
    const name = this.transferName(transfer);
    this.jobs.set(jobKey(job.executeId ?? this.executeId, job.id), {
      id: job.id,
      // rclone before 1.72 gives no executeId with the job: the run read last.
      executeId: job.executeId ?? this.executeId,
      slot: transfer.slot,
      name,
      mode: transfer.mode,
      source: transfer.source,
      destination: transfer.destination,
      startedAt: this.now(),
    });
    logger.info(`${name}: ${transfer.mode} started from Gladys (job ${job.id})`);
    // Read again in the background, every 10 seconds while it runs.
    this.schedulePoll();
    (this.polling ?? Promise.resolve())
      .catch(() => {})
      .then(() => this.pollNow())
      .catch((err) => logger.debug(`Read after start failed: ${err.message}`));
    return { id: job.id, name, transfer };
  }

  /** "Test the connection": read rclone and its remotes now, one line. */
  async testConnection() {
    await this.pollNow({ publish: true, about: true });
    const status = this.connectionStatus();
    if (!status.connected) {
      throw new ActionFailure(status.message);
    }
    const message = {};
    for (const [language, text] of Object.entries(REPORT_TEXT)) {
      message[language] = [
        text.ok(this.version),
        text.remotes(this.remotes.size),
        text.running(this.jobs.size),
      ].join(', ');
    }
    return message;
  }
}

export { ERROR_KINDS };
