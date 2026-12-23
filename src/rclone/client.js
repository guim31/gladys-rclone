// -----------------------------------------------------------------------------
// rclone client: the remote control API of `rclone rcd` (or of any rclone
// command run with --rc), checked against a real rclone 1.76.1.
//
// Every call is a POST of a JSON object to /<method>, with the Basic
// credentials of --rc-user / --rc-pass, answered by a JSON object; an error is
// { error, input, path, status } with that HTTP status. Methods used:
//
//   core/version          { version: "v1.76.1", … }
//   job/list              { executeId, jobids, runningIds, finishedIds }
//   job/status            { id, group, finished, success, error, startTime,
//                           endTime, duration }       (500 "job not found")
//   core/stats            totals since rclone started, `transferring` files;
//                         `group: "job/<id>"` for the totals of one job
//   config/listremotes    { remotes: ["gdrive", …] }
//   operations/about      { total, used, free, … } of a remote (500 "… doesn't
//                         support about" for S3 and the like)
//   sync/copy, sync/sync  `_async: true` → { jobid }
//
// rclone turns every call into a job (its id comes back in the
// X-Rclone-Jobid header), the integration's own reads included: the client
// keeps the ids of its own calls, and puts them in the stats group "gladys"
// (`_group`), so that the hub does not take them for work.
// rclone forgets a finished job after a minute (--rc-job-expire-duration).
// -----------------------------------------------------------------------------

import http from 'node:http';
import https from 'node:https';

export const ERROR_KINDS = Object.freeze({
  UNREACHABLE: 'unreachable', // no answer: down, wrong address, firewall
  TLS: 'tls', // the certificate does not verify
  AUTH: 'auth', // username or password refused
  NO_AUTH: 'no_auth', // rcd without --rc-user/--rc-pass nor --rc-no-auth
  NOT_RCLONE: 'not_rclone', // something answers, not an rclone remote control
  REDIRECT: 'redirect', // the address redirects
  RCLONE: 'rclone', // rclone refused the operation (unknown remote, path…)
  HTTP: 'http', // any other HTTP error
});

export class RcloneError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message English, for the logs (never contains a secret)
   * @param {object} [extra] { status, detail: the error text of rclone }
   */
  constructor(kind, message, extra = {}) {
    super(message);
    this.name = 'RcloneError';
    this.kind = kind;
    Object.assign(this, extra);
  }
}

const TLS_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

export const MAX_BODY_BYTES = 4 * 1024 * 1024;

/**
 * The one function that talks to the network. The client takes it as a
 * parameter: the tests replace it with an in-memory rclone
 * (test/helpers/fakeRclone.js).
 * @returns {Promise<{ status: number, headers: object, body: string }>}
 */
export function httpRequest(
  address,
  { method = 'POST', headers = {}, body, timeoutMs = 15_000 } = {},
) {
  const url = new URL(address);
  const secure = url.protocol === 'https:';
  return new Promise((resolve, reject) => {
    const request = (secure ? https : http).request(
      url,
      { method, headers, timeout: timeoutMs, agent: false },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            response.destroy(new Error('Response too large'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('error', reject);
        response.on('end', () =>
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    const timeout = () =>
      request.destroy(Object.assign(new Error('Timeout'), { code: 'ETIMEDOUT' }));
    request.on('timeout', timeout);
    // `timeout` above is an idle timeout: a server that trickles bytes is cut here.
    const deadline = setTimeout(timeout, timeoutMs);
    request.on('close', () => clearTimeout(deadline));
    request.on('error', reject);
    request.end(body);
  });
}

// --- Parsing ---------------------------------------------------------------------

/** An RFC 3339 date in ms, null otherwise (and for Go's zero time). */
export function parseDate(value) {
  if (typeof value !== 'string' || value.startsWith('0001-')) {
    return null;
  }
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.round(value) : 0);
const amount = (value) => (Number.isFinite(value) && value >= 0 ? value : null);

/** One line, 200 characters at most: an rclone error for a scene or a log. */
export function clean(text) {
  const line = typeof text === 'string' ? text.replace(/\s*\n\s*/g, ': ').trim() : '';
  return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

const ids = (value) =>
  Array.isArray(value) ? value.filter((id) => Number.isInteger(id) && id > 0) : null;

/** job/list: runningIds and finishedIds exist since rclone 1.64 (null before). */
export function parseJobList(body) {
  return {
    executeId: typeof body?.executeId === 'string' ? body.executeId : null,
    jobIds: ids(body?.jobids) ?? [],
    runningIds: ids(body?.runningIds),
  };
}

export function parseJobStatus(body) {
  return {
    id: Number.isInteger(body?.id) ? body.id : null,
    group: typeof body?.group === 'string' && body.group ? body.group : null,
    finished: body?.finished === true,
    success: body?.success === true,
    error: clean(body?.error),
    startTime: parseDate(body?.startTime),
    endTime: parseDate(body?.endTime),
    durationS: amount(body?.duration) ?? 0,
  };
}

export function parseStats(body) {
  const transferring = Array.isArray(body?.transferring)
    ? body.transferring.filter((file) => file && typeof file === 'object')
    : [];
  return {
    bytes: count(body?.bytes),
    errors: count(body?.errors),
    transfers: count(body?.transfers),
    checks: count(body?.checks),
    deletes: count(body?.deletes),
    renames: count(body?.renames),
    lastError: clean(body?.lastError),
    transferring: transferring.length,
    // The current speed: the moving average of every file in transfer.
    speed: transferring.reduce((sum, file) => sum + (amount(file.speedAvg) ?? 0), 0),
  };
}

/** operations/about: the values rclone gives, null for the others. */
export function parseAbout(body) {
  return {
    total: amount(body?.total),
    used: amount(body?.used),
    free: amount(body?.free),
  };
}

// --- The client ----------------------------------------------------------------------

/** The stats group of the integration's own calls (`_group`). */
export const OWN_GROUP = 'gladys';

// How many ids of our own calls are remembered: a cycle makes a handful of
// calls, and rclone forgets a job after a minute.
const OWN_IDS_KEPT = 500;

export class RcloneClient {
  /**
   * @param {object} options
   * @param {string} options.url base URL (src/config.js)
   * @param {string} [options.username]
   * @param {string} [options.password]
   * @param {Function} [options.request] HTTP seam
   */
  constructor({ url, username = '', password = '', request = httpRequest }) {
    this.base = url.replace(/\/+$/, '');
    this.authorization =
      username || password
        ? `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`
        : null;
    this.request = request;
    /** @type {Set<number>} ids of the jobs rclone made of our own calls */
    this.ownIds = new Set();
  }

  /**
   * Call a method of the remote control.
   * @returns {Promise<object>} the JSON answer
   */
  async call(method, params = {}, { timeoutMs = 15_000, own = true } = {}) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (this.authorization) {
      headers.Authorization = this.authorization;
    }
    let response;
    try {
      response = await this.request(`${this.base}/${method}`, {
        method: 'POST',
        headers,
        // Our own calls go to the stats group "gladys": a call abandoned
        // after a timeout, still running in rclone, is not taken for work.
        body: JSON.stringify(own ? { ...params, _group: OWN_GROUP } : params),
        timeoutMs,
      });
    } catch (err) {
      if (TLS_CODES.has(err.code)) {
        throw new RcloneError(ERROR_KINDS.TLS, `Certificate refused (${err.code})`);
      }
      throw new RcloneError(ERROR_KINDS.UNREACHABLE, `No answer (${err.code ?? err.message})`, {
        code: err.code,
      });
    }
    const jobId = Number(response.headers?.['x-rclone-jobid']);
    if (own && Number.isInteger(jobId) && jobId > 0) {
      this.remember(jobId);
    }
    const { status } = response;
    let body = null;
    try {
      body = JSON.parse(response.body);
    } catch {
      // Not JSON: not rclone, or a proxy page.
    }
    const detail = clean(body?.error);
    if (status === 401) {
      throw new RcloneError(ERROR_KINDS.AUTH, 'Username or password refused (HTTP 401)', {
        status,
      });
    }
    if (status === 403) {
      if (/authentication must be set up/i.test(detail)) {
        throw new RcloneError(ERROR_KINDS.NO_AUTH, `${method}: ${detail}`, { status, detail });
      }
      throw new RcloneError(ERROR_KINDS.AUTH, `Forbidden (HTTP 403) on ${method}`, { status });
    }
    if (status >= 300 && status < 400) {
      throw new RcloneError(ERROR_KINDS.REDIRECT, `Redirected (HTTP ${status})`, { status });
    }
    if (status === 404) {
      throw new RcloneError(ERROR_KINDS.NOT_RCLONE, `No method ${method} (HTTP 404)`, { status });
    }
    if (status === 500 && body && detail) {
      throw new RcloneError(ERROR_KINDS.RCLONE, `${method}: ${detail}`, { status, detail });
    }
    if (status !== 200) {
      throw new RcloneError(ERROR_KINDS.HTTP, `HTTP ${status} on ${method}`, { status });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new RcloneError(ERROR_KINDS.NOT_RCLONE, `Not a JSON object from ${method}`, {
        status,
      });
    }
    return body;
  }

  remember(jobId) {
    this.ownIds.add(jobId);
    if (this.ownIds.size > OWN_IDS_KEPT) {
      this.ownIds.delete(this.ownIds.values().next().value);
    }
  }

  async version() {
    const body = await this.call('core/version');
    if (typeof body.version !== 'string') {
      throw new RcloneError(ERROR_KINDS.NOT_RCLONE, 'core/version without a version');
    }
    return body.version;
  }

  async jobList() {
    return parseJobList(await this.call('job/list'));
  }

  /** The status of a job, null when rclone does not know it (any more). */
  async jobStatus(jobId) {
    try {
      return parseJobStatus(await this.call('job/status', { jobid: jobId }));
    } catch (err) {
      if (err instanceof RcloneError && err.kind === ERROR_KINDS.RCLONE) {
        return null; // "job not found": expired, or rclone restarted
      }
      throw err;
    }
  }

  /** The totals since rclone started, or of one stats group ("job/12"). */
  async stats(group) {
    return parseStats(await this.call('core/stats', group ? { group } : {}));
  }

  async remotes() {
    const body = await this.call('config/listremotes');
    return Array.isArray(body.remotes)
      ? body.remotes.filter((name) => typeof name === 'string' && name)
      : [];
  }

  /**
   * The space of a remote; `{ supported: false }` when its backend has no
   * "about" (S3, SFTP without df…). A cloud may take its time: 20 seconds.
   */
  async about(remote) {
    try {
      return {
        supported: true,
        ...parseAbout(
          await this.call('operations/about', { fs: `${remote}:` }, { timeoutMs: 20_000 }),
        ),
      };
    } catch (err) {
      if (err instanceof RcloneError && /support about/i.test(err.detail ?? '')) {
        return { supported: false };
      }
      throw err;
    }
  }

  /**
   * Start a copy or a sync in the background.
   * @param {'copy'|'sync'} mode
   * @returns {Promise<{ id: number, executeId: string|null }>} the job, and
   *   the run of rclone it belongs to
   */
  async start(mode, source, destination) {
    const body = await this.call(
      mode === 'sync' ? 'sync/sync' : 'sync/copy',
      { srcFs: source, dstFs: destination, _async: true },
      // The job of this call is the transfer itself: not one of our reads.
      { own: false },
    );
    if (!Number.isInteger(body.jobid)) {
      throw new RcloneError(ERROR_KINDS.NOT_RCLONE, 'No job id in the answer');
    }
    return {
      id: body.jobid,
      executeId: typeof body.executeId === 'string' ? body.executeId : null,
    };
  }
}
