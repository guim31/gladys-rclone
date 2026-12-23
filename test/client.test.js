// -----------------------------------------------------------------------------
// The rclone client on the real answers of rclone 1.76.1 (test/fixtures/rclone),
// and the configuration: what is parsed, how every error is classified, the
// ids of its own calls, the address typed by the user.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ERROR_KINDS, RcloneClient, RcloneError, parseDate } from '../src/rclone/client.js';
import { DEFAULT_CONFIG, normalizeConfig, parseServerUrl } from '../src/config.js';

const fixture = async (name) =>
  JSON.parse(await readFile(new URL(`./fixtures/rclone/${name}.json`, import.meta.url), 'utf8'));

/** A client whose every call answers `name` (a fixture), recording the requests. */
async function clientOf(name, extra = {}) {
  const answer = await fixture(name);
  const requests = [];
  const client = new RcloneClient({
    url: 'http://192.0.2.10:5572/',
    username: 'gladys',
    password: 'secret',
    request: async (url, options) => {
      requests.push({ url, ...options });
      return {
        status: answer.status,
        headers: answer.headers,
        body: typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body),
      };
    },
    ...extra,
  });
  return { client, requests };
}

async function kindOf(promise) {
  try {
    await promise;
  } catch (err) {
    assert.ok(err instanceof RcloneError, err.message);
    return err.kind;
  }
  assert.fail('no error');
}

test('every call is a POST of JSON with the Basic credentials', async () => {
  const { client, requests } = await clientOf('core-version');
  assert.equal(await client.version(), 'v1.76.1');
  assert.equal(requests[0].url, 'http://192.0.2.10:5572/core/version');
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].body, '{"_group":"gladys"}', 'our calls in the group "gladys"');
  assert.equal(
    requests[0].headers.Authorization,
    `Basic ${Buffer.from('gladys:secret').toString('base64')}`,
  );
  // --rc-no-auth: no header at all.
  const open = new RcloneClient({ url: 'http://192.0.2.10:5572', request: client.request });
  await open.version();
  assert.equal(requests[1].headers.Authorization, undefined);
});

test('the ids of its own calls are kept, not the one of a transfer started', async () => {
  const { client } = await clientOf('core-version');
  await client.version();
  assert.deepEqual([...client.ownIds], [1]);
  const started = await clientOf('sync-started');
  assert.deepEqual(await started.client.start('sync', 'alpha:', 'beta:mirror'), {
    id: 8,
    executeId: '8cb5b07a-d2f9-4c77-887d-8cf0c5081053',
  });
  assert.equal(
    JSON.parse(started.requests[0].body)._group,
    undefined,
    'the transfer keeps its group',
  );
  assert.deepEqual([...started.client.ownIds], []);
  assert.equal(JSON.parse(started.requests[0].body)._async, true);
  assert.match(started.requests[0].url, /\/sync\/sync$/);
});

test('job/list, job/status and core/stats, as rclone gives them', async () => {
  const list = await (await clientOf('job-list-running')).client.jobList();
  assert.equal(list.executeId, '8cb5b07a-d2f9-4c77-887d-8cf0c5081053');
  assert.deepEqual(list.runningIds, [8, 9]);
  assert.equal(list.jobIds.length, 9);

  const running = await (await clientOf('job-status-running')).client.jobStatus(8);
  assert.equal(running.finished, false);
  assert.equal(running.endTime, null, "Go's zero time");

  const success = await (await clientOf('job-status-success')).client.jobStatus(8);
  assert.deepEqual(
    { ...success, durationS: Math.round(success.durationS) },
    {
      id: 8,
      group: 'job/8',
      finished: true,
      success: true,
      error: '',
      startTime: Date.parse('2026-12-23T14:53:19.435Z'),
      endTime: Date.parse('2026-12-23T14:53:34.083Z'),
      durationS: 15,
    },
  );
  const failed = await (await clientOf('job-status-failed')).client.jobStatus(28);
  assert.equal(failed.success, false);
  assert.equal(failed.error, 'directory not found');
  assert.equal(await (await clientOf('job-status-not-found')).client.jobStatus(99999), null);

  const stats = await (await clientOf('stats-transferring')).client.stats();
  assert.equal(stats.transferring, 1);
  assert.equal(Math.round(stats.speed), 348153);
  const group = await (await clientOf('stats-group-failed')).client.stats('job/28');
  assert.equal(group.errors, 1);
  assert.equal(group.lastError, 'directory not found');
  const done = await (await clientOf('stats-group-success')).client.stats('job/8');
  assert.deepEqual([done.transfers, done.bytes, done.checks], [1, 3_000_000, 3]);
});

test('the remotes and their space; a backend without "about" is no error', async () => {
  assert.deepEqual(await (await clientOf('listremotes')).client.remotes(), [
    'alpha',
    'beta',
    'nos3',
  ]);
  const alpha = await clientOf('about-alpha');
  assert.deepEqual(await alpha.client.about('alpha'), {
    supported: true,
    total: 500_000_000_000,
    used: 380_000_000_000,
    free: 120_000_000_000,
  });
  assert.deepEqual(JSON.parse(alpha.requests[0].body), { fs: 'alpha:', _group: 'gladys' });
  assert.deepEqual(await (await clientOf('about-unsupported')).client.about('nos3'), {
    supported: false,
  });
  const unknown = await clientOf('about-unknown-remote');
  try {
    await unknown.client.about('nope');
    assert.fail('no error');
  } catch (err) {
    assert.equal(err.kind, ERROR_KINDS.RCLONE);
    assert.equal(err.detail, 'didn\'t find section in config file ("nope")');
  }
});

test('every error has its kind, and no secret in its message', async () => {
  assert.equal(await kindOf((await clientOf('error-auth')).client.version()), ERROR_KINDS.AUTH);
  assert.equal(
    await kindOf((await clientOf('error-method')).client.version()),
    ERROR_KINDS.NOT_RCLONE,
  );
  const answer = (status, body, headers = {}) =>
    new RcloneClient({
      url: 'http://192.0.2.10:5572',
      username: 'gladys',
      password: 'secret',
      request: async () => ({ status, headers, body }),
    });
  const unset = JSON.stringify({
    error:
      'authentication must be set up on the rc server to use "job/list" or the --rc-no-auth flag must be in use',
    status: 403,
  });
  assert.equal(await kindOf(answer(403, unset).jobList()), ERROR_KINDS.NO_AUTH);
  assert.equal(await kindOf(answer(403, 'Forbidden').jobList()), ERROR_KINDS.AUTH);
  assert.equal(await kindOf(answer(301, '').jobList()), ERROR_KINDS.REDIRECT);
  assert.equal(await kindOf(answer(200, '<html></html>').jobList()), ERROR_KINDS.NOT_RCLONE);
  assert.equal(await kindOf(answer(502, 'Bad gateway').jobList()), ERROR_KINDS.HTTP);
  const failing = (code) =>
    new RcloneClient({
      url: 'http://192.0.2.10:5572',
      password: 'secret',
      request: async () => {
        throw Object.assign(new Error(`connect ${code}`), { code });
      },
    });
  assert.equal(await kindOf(failing('ECONNREFUSED').version()), ERROR_KINDS.UNREACHABLE);
  assert.equal(await kindOf(failing('ETIMEDOUT').version()), ERROR_KINDS.UNREACHABLE);
  assert.equal(await kindOf(failing('DEPTH_ZERO_SELF_SIGNED_CERT').version()), ERROR_KINDS.TLS);
  try {
    await answer(401, '').version();
  } catch (err) {
    assert.ok(!err.message.includes('secret'));
  }
});

test("dates: RFC 3339, and Go's zero time as none", () => {
  assert.equal(parseDate('0001-01-01T00:00:00Z'), null);
  assert.equal(parseDate('2026-12-23T14:53:34.083892099Z'), Date.parse('2026-12-23T14:53:34.083Z'));
  assert.equal(parseDate(undefined), null);
});

test('the address: a bare host means http on port 5572, credentials are refused', () => {
  assert.equal(parseServerUrl('192.0.2.10'), 'http://192.0.2.10:5572');
  assert.equal(parseServerUrl(' 192.0.2.10:8080 '), 'http://192.0.2.10:8080');
  assert.equal(parseServerUrl('https://rclone.example.org/'), 'https://rclone.example.org');
  assert.equal(parseServerUrl('http://192.0.2.10:5572/#/dashboard'), 'http://192.0.2.10:5572');
  assert.equal(parseServerUrl('http://192.0.2.10:5572/rc/'), 'http://192.0.2.10:5572/rc');
  assert.equal(parseServerUrl('http://user:pass@192.0.2.10:5572'), null);
  assert.equal(parseServerUrl('ftp://192.0.2.10'), null);
  assert.equal(parseServerUrl(''), null);
});

test('the configuration: defaults, transfers, sync allowed only when asked', () => {
  const empty = normalizeConfig({});
  assert.equal(empty.url, null);
  assert.equal(empty.pollIntervalMs, 60_000);
  assert.equal(empty.language, 'fr');
  assert.equal(empty.allowSync, false);
  assert.deepEqual(
    empty.transfers.map((transfer) => [transfer.slot, transfer.mode, transfer.configured]),
    [
      ['1', 'copy', false],
      ['2', 'copy', false],
      ['3', 'copy', false],
    ],
  );
  const config = normalizeConfig({
    ...DEFAULT_CONFIG,
    url: '192.0.2.10',
    password: ' spaced ',
    poll_interval: '300',
    allow_sync: true,
    transfer_2_name: '  Docs ',
    transfer_2_mode: 'sync',
    transfer_2_source: ' /srv/docs ',
    transfer_2_destination: 'gdrive:Docs',
    transfer_3_mode: 'move',
    transfer_3_source: 'a\nb',
    transfer_3_destination: 'c',
  });
  assert.equal(config.password, ' spaced ');
  assert.equal(config.pollIntervalMs, 300_000);
  assert.equal(config.allowSync, true);
  assert.deepEqual(config.transfers[1], {
    slot: '2',
    name: 'Docs',
    mode: 'sync',
    source: '/srv/docs',
    destination: 'gdrive:Docs',
    configured: true,
  });
  assert.equal(config.transfers[2].mode, 'copy', 'an unknown mode is a copy');
  assert.equal(config.transfers[2].configured, false, 'a line break is refused');
});
