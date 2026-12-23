// -----------------------------------------------------------------------------
// The hub against the SDK's fake Gladys and a fake rclone: discovery, states,
// transfers started from a scene and from the widget, the end of the jobs
// (Gladys's, other clients', a restart of rclone), errors, quiet logs, the
// widget and the reading timer of the container.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { SERVER_KEYS, SPACE_KEYS, remoteIds, serverIds } from '../src/devices.js';
import { TRIGGERS, WIDGET_KEY } from '../src/hub.js';
import {
  FakeRclone,
  PASSWORD,
  baseConfig,
  createDevices,
  createWorld,
  settle,
} from './helpers/world.js';

const events = (world, key) => world.fake.sceneEvents.filter((event) => event.key === key);
const server = (world, key) => world.fake.lastState(serverIds(world.gladys).feature(key));
const remote = (world, name, key) =>
  world.fake.lastState(remoteIds(world.gladys, name).feature(key));

/** Start transfer `slot` from a scene; the job id of the fake. */
async function start(world, slot = '1') {
  const ack = await world.fake.sceneAction('start_transfer', { transfer: slot });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  await settle();
  return ack.data.outputs.job_id;
}

test('the remote control and the remotes that tell their space, proposed in Discovery', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const devices = world.fake.discoveredDevices;
  assert.deepEqual(
    devices.map((device) => device.name),
    ['Rclone', 'Rclone alpha', 'Rclone beta'],
    'nos3 (S3) gives no space: no device',
  );
  for (const device of devices) {
    assert.equal(device.should_poll, false);
    assert.equal(device.poll_frequency, undefined);
  }
  assert.deepEqual(
    devices[2].features.map((feature) => feature.external_id),
    Object.values(SPACE_KEYS).map((key) => remoteIds(world.gladys, 'beta').feature(key)),
  );
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('the states of the added devices', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  assert.equal(server(world, SERVER_KEYS.TRANSFERRING), 0);
  assert.equal(server(world, SERVER_KEYS.SPEED), 0);
  assert.equal(server(world, SERVER_KEYS.TRANSFERRED), 123.5);
  assert.equal(server(world, SERVER_KEYS.ERRORS), 2);
  assert.equal(server(world, SERVER_KEYS.RUNNING_JOBS), 0);
  assert.equal(server(world, SERVER_KEYS.LAST_JOB), 'No job yet');
  assert.equal(remote(world, 'alpha', SPACE_KEYS.USED), 380);
  assert.equal(remote(world, 'alpha', SPACE_KEYS.FREE), 120);
  assert.equal(remote(world, 'beta', SPACE_KEYS.TOTAL), 2000);
  const transports = world.fake.transports.map((entry) => entry.transport);
  assert.deepEqual(transports, ['local', 'local', 'local']);

  // A file in transfer: speed, transferring.
  world.rclone.transferring = [{ name: 'big.bin', speedAvg: 2_500_000, percentage: 30 }];
  await world.hub.pollNow();
  assert.equal(server(world, SERVER_KEYS.TRANSFERRING), 1);
  assert.equal(server(world, SERVER_KEYS.SPEED), 2.5);
});

test('"Start a transfer": a copy in the background, then "A job succeeds"', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  const id = await start(world, '1');
  const call = world.rclone.requests.find((request) => request.method === 'sync/copy');
  assert.deepEqual(call.params, {
    srcFs: '/srv/photos',
    dstFs: 'alpha:Backup/photos',
    _async: true,
  });
  assert.equal(server(world, SERVER_KEYS.RUNNING_JOBS), 1);
  assert.equal(server(world, SERVER_KEYS.TRANSFERRING), 1);

  await world.hub.pollNow();
  assert.equal(events(world, TRIGGERS.SUCCEEDED).length, 0, 'still running');

  world.rclone.finish(id, { stats: { transfers: 3, bytes: 3_000_000, checks: 3 }, seconds: 15 });
  world.clock.advance(10_000);
  await world.hub.pollNow();
  assert.deepEqual(events(world, TRIGGERS.SUCCEEDED), [
    {
      key: TRIGGERS.SUCCEEDED,
      data: {
        transfer: '1',
        name: 'Photos',
        mode: 'copy',
        source: '/srv/photos',
        destination: 'alpha:Backup/photos',
        duration_seconds: 15,
        files: 3,
        size: '3.0 MB',
      },
    },
  ]);
  assert.equal(server(world, SERVER_KEYS.RUNNING_JOBS), 0);
  assert.match(server(world, SERVER_KEYS.LAST_JOB), /^OK · 23\/12,? \d\d:\d\d · Photos$/);

  // Announced once.
  world.clock.advance(10_000);
  await world.hub.pollNow();
  assert.equal(events(world, TRIGGERS.SUCCEEDED).length, 1);
});

test('a job that fails fires "A job fails" with the message of rclone', async (t) => {
  const world = await createWorld({ config: baseConfig({ allow_sync: true, language: 'fr' }) });
  t.after(() => world.app.stop());
  const id = await start(world, '2');
  assert.ok(world.rclone.requests.some((request) => request.method === 'sync/sync'));
  world.rclone.finish(id, {
    success: false,
    error: 'directory not found',
    stats: { errors: 1, lastError: 'directory not found' },
    seconds: 1,
  });
  await world.hub.pollNow();
  assert.deepEqual(events(world, TRIGGERS.FAILED)[0].data, {
    transfer: '2',
    name: 'Transfert 2',
    mode: 'sync',
    source: '/srv/documents',
    destination: 'beta:documents',
    duration_seconds: 1,
    message: 'directory not found',
    errors: 1,
  });
});

test('"Start a transfer" refuses in red: empty, sync not allowed, running, rclone down', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());

  const empty = await world.fake.sceneAction('start_transfer', { transfer: '3' });
  assert.equal(empty.success, false);
  assert.match(empty.error.fr, /pas de source ou pas de destination/);

  const sync = await world.fake.sceneAction('start_transfer', { transfer: '2' });
  assert.equal(sync.success, false);
  assert.match(sync.error.fr, /Autoriser la synchro/);
  assert.ok(!world.rclone.requests.some((request) => request.method === 'sync/sync'));

  const id = await start(world, '1');
  const twice = await world.fake.sceneAction('start_transfer', { transfer: '1' });
  assert.equal(twice.success, false);
  assert.match(twice.error.de, /läuft bereits/);

  const unknown = await world.fake.sceneAction('start_transfer', { transfer: '9' });
  assert.equal(unknown.success, false);

  world.rclone.finish(id);
  await world.hub.pollNow();
  world.rclone.down = true;
  const down = await world.fake.sceneAction('start_transfer', { transfer: '1' });
  assert.equal(down.success, false);
  assert.match(down.error.fr, /rclone ne répond pas/);
});

test('a job started elsewhere is followed while it runs, and announced if it did work', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const copy = world.rclone.startForeign();
  const listing = world.rclone.startForeign();
  await world.hub.pollNow();
  assert.equal(world.hub.jobs.size, 2);
  assert.equal(world.hub.config.pollIntervalMs, 60_000);

  world.rclone.finish(copy, { stats: { transfers: 1, bytes: 1000 } });
  world.rclone.finish(listing, { stats: { listed: 120 } });
  await world.hub.pollNow();
  const done = events(world, TRIGGERS.SUCCEEDED);
  assert.equal(done.length, 1, 'the listing moved nothing: not announced');
  assert.equal(done[0].data.transfer, 'other');
  assert.equal(done[0].data.name, `rclone job ${copy}`);
  assert.equal(done[0].data.mode, '');
  assert.equal(world.hub.jobs.size, 0);
});

test('the reads of the integration, and calls of others already ended, are no jobs', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  for (let cycle = 0; cycle < 5; cycle += 1) {
    world.clock.advance(60_000);
    await world.hub.pollNow();
  }
  assert.equal(world.hub.jobs.size, 0);
  assert.deepEqual(world.fake.sceneEvents, []);
});

test('rclone restarted while a job ran: "A job fails", the job is lost', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await start(world, '1');
  world.clock.advance(30_000);
  world.rclone.restart();
  await world.hub.pollNow();
  const failed = events(world, TRIGGERS.FAILED);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].data.message, 'rclone restarted during the job');
  assert.equal(failed[0].data.duration_seconds, 30);
  assert.equal(world.hub.jobs.size, 0);
  // The new run starts again at job 1: nothing taken for a job.
  await world.hub.pollNow();
  assert.equal(world.hub.jobs.size, 0);
});

test('a job forgotten by rclone while it was not read: no event, not followed any more', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const id = await start(world, '1');
  world.rclone.finish(id);
  world.clock.advance(5 * 60_000);
  await world.hub.pollNow();
  assert.deepEqual(world.fake.sceneEvents, []);
  assert.equal(world.hub.jobs.size, 0);
});

test('rclone down, wrong password, no authentication set up: a status, the badge, no crash', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);

  world.rclone.down = true;
  await world.hub.pollNow();
  assert.deepEqual(world.fake.connectionStatus, {
    connected: false,
    message: {
      en: 'rclone does not answer',
      fr: 'rclone ne répond pas',
      de: 'rclone antwortet nicht',
      es: 'rclone no responde',
    },
  });
  assert.equal(world.fake.transports.at(-1).transport, 'unreachable');

  world.rclone.down = false;
  world.rclone.password = 'changed';
  await world.hub.pollNow();
  assert.match(world.fake.connectionStatus.message.fr, /mot de passe refusé/);

  world.rclone.password = PASSWORD;
  await world.hub.pollNow();
  assert.equal(world.fake.connectionStatus.connected, true);
  assert.equal(world.fake.transports.at(-1).transport, 'local');

  const unset = await createWorld({ rclone: new FakeRclone({ auth: 'unset' }) });
  t.after(() => unset.app.stop());
  assert.match(unset.fake.connectionStatus.message.en, /--rc-user and --rc-pass/);
});

test('no address, or one not understood: a status in four languages', async (t) => {
  const none = await createWorld({ config: { language: 'en' } });
  t.after(() => none.app.stop());
  assert.equal(none.fake.connectionStatus.connected, false);
  assert.match(none.fake.connectionStatus.message.es, /Introduzca la dirección/);
  assert.deepEqual(none.fake.discoveredDevices, []);

  const bad = await createWorld({ config: baseConfig({ url: 'ftp://192.0.2.10' }) });
  t.after(() => bad.app.stop());
  assert.match(bad.fake.connectionStatus.message.fr, /Adresse incomprise/);
});

test('a remote whose space fails keeps its device, badge unreachable', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  world.rclone.remotes.get('beta').error = "couldn't fetch token: unauthorized_client";
  await world.hub.pollNow({ about: true });
  assert.deepEqual(
    world.fake.discoveredDevices.map((device) => device.name),
    ['Rclone', 'Rclone alpha', 'Rclone beta'],
  );
  const badge = world.fake.transports.filter(
    (entry) => entry.device_external_id === remoteIds(world.gladys, 'beta').device,
  );
  assert.equal(badge.at(-1).transport, 'unreachable');
});

test('"Test the connection" sums up rclone, or fails in red', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const ack = await world.fake.action('test_connection');
  assert.equal(ack.success, true);
  assert.equal(ack.data.message.fr, 'Connecté à rclone v1.76.1, 3 distant(s), 0 tâche(s) en cours');
  world.rclone.down = true;
  const failed = await world.fake.action('test_connection');
  assert.equal(failed.success, false);
  assert.equal(failed.error.fr, 'rclone ne répond pas');
});

test('the widget: valid content, the last job, the remotes, a button per transfer', async (t) => {
  const world = await createWorld({ config: baseConfig({ allow_sync: true }) });
  t.after(() => world.app.stop());
  for (const language of ['en', 'fr', 'de', 'es']) {
    const ack = await world.fake.widgetGet(WIDGET_KEY, { settings: {}, language });
    assert.equal(ack.success, true, ack.error);
    const content = ack.data.content;
    assert.deepEqual(validateWidgetContent(content), []);
    assert.ok(content.components.length <= 8);
  }
  const ack = await world.fake.widgetGet(WIDGET_KEY, { settings: {}, language: 'en' });
  const { components } = ack.data.content;
  const status = components.find((c) => c.type === 'status');
  assert.deepEqual(
    status.items.map((item) => [item.label, item.value, item.color]),
    [
      ['Last job', 'No job yet', 'neutral'],
      ['alpha', '120.0 GB free', 'neutral'],
      ['beta', '50.0 GB free', 'warning'],
    ],
  );
  const buttons = components.filter((c) => c.type === 'button');
  assert.deepEqual(
    buttons.map((button) => [button.label, button.action]),
    [
      ['Photos', { key: 'copy_1', confirm: false }],
      ['Transfer 2', { key: 'sync_2', confirm: true }],
      ['Refresh', { key: 'refresh' }],
    ],
  );

  // Sync not allowed: no button for it.
  await world.fake.configUpdated(baseConfig());
  const copyOnly = await world.fake.widgetGet(WIDGET_KEY, { settings: {} });
  assert.deepEqual(
    copyOnly.data.content.components.filter((c) => c.type === 'button').map((c) => c.label),
    ['Photos', 'Refresh'],
  );
  await world.fake.configUpdated(baseConfig({ allow_sync: true }));

  const hidden = await world.fake.widgetGet(WIDGET_KEY, {
    settings: { show_remotes: false, show_buttons: false },
  });
  const rest = hidden.data.content.components;
  assert.equal(rest.find((c) => c.type === 'status').items.length, 1);
  assert.equal(rest.filter((c) => c.type === 'button').length, 1);

  const started = await world.fake.widgetAction(WIDGET_KEY, 'sync_2');
  assert.equal(started.success, true, JSON.stringify(started.error));
  assert.equal(started.data.message.fr, 'Lancé : Transfert 2');
  assert.equal(started.data.message.en, 'Started: Transfer 2');
  assert.ok(world.rclone.requests.some((request) => request.method === 'sync/sync'));
  const again = await world.fake.widgetAction(WIDGET_KEY, 'sync_2');
  assert.equal(again.success, false);

  const refreshed = await world.fake.widgetAction(WIDGET_KEY, 'refresh');
  assert.equal(refreshed.success, true);
  world.rclone.down = true;
  const refusedRefresh = await world.fake.widgetAction(WIDGET_KEY, 'refresh');
  assert.equal(refusedRefresh.success, false);
  assert.equal(refusedRefresh.error.fr, 'rclone ne répond pas');
  const down = await world.fake.widgetGet(WIDGET_KEY, { settings: {} });
  assert.deepEqual(validateWidgetContent(down.data.content), []);
});

test('two starts of one transfer at once: one job, the other refused', async (t) => {
  const world = await createWorld({ config: baseConfig({ allow_sync: true }) });
  t.after(() => world.app.stop());
  const [a, b] = await Promise.all([
    world.fake.sceneAction('start_transfer', { transfer: '2' }),
    world.fake.widgetAction(WIDGET_KEY, 'sync_2'),
  ]);
  assert.deepEqual([a.success, b.success].sort(), [false, true]);
  assert.equal(world.rclone.requests.filter((r) => r.method === 'sync/sync').length, 1);
});

test('a transfer started right after rclone restarted is of the new run', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.rclone.restart();
  const id = await start(world, '1');
  await world.hub.pollNow();
  assert.deepEqual(world.fake.sceneEvents, []);
  assert.equal(world.hub.jobs.size, 1);
  world.rclone.finish(id, { stats: { transfers: 1 } });
  await world.hub.pollNow();
  assert.deepEqual(
    world.fake.sceneEvents.map((event) => [event.key, event.data.transfer]),
    [[TRIGGERS.SUCCEEDED, '1']],
  );
});

test('a job of another client lost to a restart is not announced', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.rclone.startForeign();
  await world.hub.pollNow();
  assert.equal(world.hub.jobs.size, 1);
  world.rclone.restart();
  await world.hub.pollNow();
  assert.deepEqual(world.fake.sceneEvents, []);
  assert.equal(world.hub.jobs.size, 0);
});

test('other credentials for the same rclone keep the transfer running', async (t) => {
  const world = await createWorld({ config: baseConfig({ allow_sync: true }) });
  t.after(() => world.app.stop());
  const id = await start(world, '2');
  world.rclone.password = 'renewed';
  await world.fake.configUpdated(baseConfig({ allow_sync: true, password: 'renewed' }));
  const again = await world.fake.sceneAction('start_transfer', { transfer: '2' });
  assert.equal(again.success, false, 'still running');
  world.rclone.finish(id, { stats: { transfers: 1 } });
  await world.hub.pollNow();
  assert.equal(events(world, TRIGGERS.SUCCEEDED)[0].data.transfer, '2');
});

test('a change of the transfers refreshes the widget', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const before = world.fake.widgetRefreshes.length;
  await world.fake.configUpdated(baseConfig({ transfer_1_mode: 'sync', allow_sync: true }));
  assert.ok(world.fake.widgetRefreshes.length > before);
});

test('a cloud that does not answer: its remote fails alone, the job ends are announced', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  const id = await start(world, '1');
  world.rclone.remotes.get('beta').hang = true;
  world.rclone.finish(id, { stats: { transfers: 1 } });
  await world.hub.pollNow();
  assert.equal(events(world, TRIGGERS.SUCCEEDED).length, 1);
  assert.equal(world.fake.connectionStatus.connected, true);
  assert.equal(world.hub.remotes.get('beta').failed, true);
  assert.equal(world.hub.remotes.get('alpha').failed, false);
  // Its "about", still running in rclone, is ours: not followed.
  await world.hub.pollNow();
  assert.equal(world.hub.jobs.size, 0);
  // A remote whose storage gives nothing has no row.
  world.rclone.remotes.get('beta').hang = false;
  world.rclone.remotes.get('alpha').about = {};
  await world.hub.pollNow({ about: true });
  const ack = await world.fake.widgetGet(WIDGET_KEY, { settings: {} });
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  const rows = ack.data.content.components.find((c) => c.type === 'status').items;
  assert.deepEqual(
    rows.map((row) => row.label),
    ['Photos', 'beta'],
  );
});

test('an rclone that gives no executeId with the job: the transfer is no failure', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.rclone.startWithoutRun = true;
  const id = await start(world, '1');
  await world.hub.pollNow();
  assert.deepEqual(world.fake.sceneEvents, []);
  const again = await world.fake.sceneAction('start_transfer', { transfer: '1' });
  assert.equal(again.success, false, 'still followed on its slot');
  world.rclone.finish(id, { stats: { transfers: 1 } });
  await world.hub.pollNow();
  assert.deepEqual(
    world.fake.sceneEvents.map((event) => [event.key, event.data.transfer]),
    [[TRIGGERS.SUCCEEDED, '1']],
  );
});

test('a dashboard still showing a copy button never starts the sync it became', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await world.fake.configUpdated(baseConfig({ transfer_1_mode: 'sync', allow_sync: true }));
  const stale = await world.fake.widgetAction(WIDGET_KEY, 'copy_1');
  assert.equal(stale.success, false);
  assert.match(stale.error.fr, /actualisez le tableau de bord/);
  assert.ok(!world.rclone.requests.some((request) => request.method.startsWith('sync/')));
});

test('a new address for the same rclone keeps the transfer; another rclone drops it silently', async (t) => {
  const world = await createWorld({ config: baseConfig({ allow_sync: true }) });
  t.after(() => world.app.stop());
  const id = await start(world, '2');
  await world.fake.configUpdated(
    baseConfig({ allow_sync: true, url: 'http://rclone.example.org:5572' }),
  );
  const again = await world.fake.sceneAction('start_transfer', { transfer: '2' });
  assert.equal(again.success, false, 'still running');
  world.rclone.finish(id, { stats: { transfers: 1 } });
  await world.hub.pollNow();
  assert.equal(events(world, TRIGGERS.SUCCEEDED)[0].data.transfer, '2');

  await start(world, '1');
  world.rclone.restart(); // the new address reaches another run of rclone
  await world.fake.configUpdated(baseConfig({ allow_sync: true, url: 'http://192.0.2.11:5572' }));
  assert.equal(events(world, TRIGGERS.FAILED).length, 0);
  assert.equal(world.hub.jobs.size, 0);
});

test('the widget names the last job in the language of the dashboard', async (t) => {
  const world = await createWorld({ config: baseConfig({ language: 'fr', allow_sync: true }) });
  t.after(() => world.app.stop());
  const id = await start(world, '2');
  world.rclone.finish(id, { stats: { transfers: 1 } });
  await world.hub.pollNow();
  const ack = await world.fake.widgetGet(WIDGET_KEY, { settings: {}, language: 'en' });
  const rows = ack.data.content.components.find((c) => c.type === 'status').items;
  assert.equal(rows[0].label, 'Transfer 2');
});

test('rclone gone during the read: every remote refused means rclone down', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const request = world.rclone.request;
  world.rclone.request = null;
  // job/list and core/stats answer, then the door closes.
  world.hub.client.request = async (url, options) => {
    if (url.endsWith('/operations/about')) {
      throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    }
    return request(url, options);
  };
  await world.hub.pollNow({ about: true });
  assert.equal(world.fake.connectionStatus.connected, false);
});

async function captureLogs(t, level, fn) {
  const lines = [];
  const write = (chunk) => {
    lines.push(...String(chunk).split('\n').filter(Boolean));
    return true;
  };
  const before = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  const stdout = t.mock.method(process.stdout, 'write', write);
  const stderr = t.mock.method(process.stderr, 'write', write);
  try {
    await fn();
  } finally {
    stdout.mock.restore();
    stderr.mock.restore();
    process.env.LOG_LEVEL = before;
  }
  return lines;
}

test('a normal reading cycle writes nothing at the info level, nor the password', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  const lines = await captureLogs(t, 'info', async () => {
    for (let cycle = 0; cycle < 6; cycle += 1) {
      world.clock.advance(10 * 60_000);
      await world.hub.pollNow();
    }
  });
  assert.ok(!lines.join('\n').includes(PASSWORD));
  assert.deepEqual(lines, []);
});

test('the internal timer reads rclone, every 10 seconds while a job runs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const world = await createWorld({ timers: true });
  t.after(() => world.app.stop());
  const reads = () => world.rclone.requests.filter((r) => r.method === 'job/list').length;
  const before = reads();
  t.mock.timers.tick(60_000);
  await settle();
  assert.equal(reads(), before + 1, 'every minute by default, without onPoll');

  world.rclone.startForeign();
  t.mock.timers.tick(60_000);
  await settle();
  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(reads(), before + 3, 'every 10 seconds while a job runs');
});
