// -----------------------------------------------------------------------------
// An in-memory rclone remote control, behind the HTTP seam of the client
// (src/rclone/client.js), shaped on the answers of a real rclone 1.76.1
// (test/fixtures/rclone): every call is a job (X-Rclone-Jobid), a finished
// job is forgotten after a minute, a copy or a sync started with `_async`
// runs until the test ends it, a restart changes the executeId and starts the
// ids again at 1.
// -----------------------------------------------------------------------------

export const BASE = 'http://192.0.2.10:5572';
export const USERNAME = 'gladys';
export const PASSWORD = 'not-a-real-password';

const GB = 1e9;

const zeroStats = () => ({
  bytes: 0,
  checks: 0,
  deletedDirs: 0,
  deletes: 0,
  elapsedTime: 1,
  errors: 0,
  eta: null,
  fatalError: false,
  listed: 0,
  renames: 0,
  retryError: false,
  speed: 0,
  totalBytes: 0,
  totalChecks: 0,
  totalTransfers: 0,
  transferTime: 0,
  transfers: 0,
  updatedDirs: 0,
});

const json = (status, body, jobId) => ({
  status,
  headers: jobId ? { 'x-rclone-jobid': String(jobId) } : {},
  body: JSON.stringify(body),
});

export class FakeRclone {
  /**
   * @param {object} [options]
   * @param {() => number} [options.now]
   * @param {'basic'|'none'|'unset'} [options.auth] Basic credentials, --rc-no-auth,
   *   or neither (the methods that need authentication answer 403)
   */
  constructor({ now = () => Date.now(), auth = 'basic' } = {}) {
    this.now = now;
    this.auth = auth;
    this.username = USERNAME;
    this.password = PASSWORD;
    this.version = 'v1.76.1';
    this.executeId = 'c0ffee00-0000-4000-8000-000000000001';
    this.nextId = 1;
    /** @type {Map<number, object>} */
    this.jobs = new Map();
    this.expireMs = 60_000;
    this.remotes = new Map([
      ['alpha', { about: { total: 500 * GB, used: 380 * GB, free: 120 * GB } }],
      ['beta', { about: { total: 2000 * GB, used: 1950 * GB, free: 50 * GB, trashed: 0 } }],
      ['nos3', { unsupported: 'S3 root' }],
    ]);
    this.global = { ...zeroStats(), bytes: 123_456_789, errors: 2, transfers: 12 };
    this.transferring = [];
    this.down = false;
    this.startWithoutRun = false;
    /** @type {Set<string>} methods whose job keeps running after the call */
    this.slow = new Set();
    /** @type {{ method: string, params: object }[]} */
    this.requests = [];
    this.request = this.request.bind(this);
  }

  newJob({ running = false, stats = zeroStats(), group = null } = {}) {
    const id = this.nextId;
    this.nextId += 1;
    const now = this.now();
    this.jobs.set(id, {
      id,
      group: group ?? `job/${id}`,
      finished: !running,
      success: !running,
      error: '',
      start: now,
      end: running ? null : now,
      stats,
    });
    return id;
  }

  /** A copy or a sync started by another client (rclone GUI, a script). */
  startForeign() {
    return this.newJob({ running: true });
  }

  /** End a running job: a success, or an error with its message. */
  finish(id, { success = true, error = '', stats = {}, seconds = 42 } = {}) {
    const job = this.jobs.get(id);
    job.finished = true;
    job.success = success;
    job.error = error;
    job.end = job.start + seconds * 1000;
    job.stats = { ...zeroStats(), ...stats };
  }

  restart() {
    this.executeId = `c0ffee00-0000-4000-8000-${String(Number(this.executeId.slice(-12)) + 1).padStart(12, '0')}`;
    this.nextId = 1;
    this.jobs.clear();
  }

  /** The ids rclone still knows: the running jobs, the finished ones for a minute. */
  liveJobs() {
    const now = this.now();
    for (const [id, job] of this.jobs) {
      if (job.finished && now - job.end > this.expireMs) {
        this.jobs.delete(id);
      }
    }
    return [...this.jobs.values()];
  }

  status(job) {
    const iso = (time) => (time === null ? '0001-01-01T00:00:00Z' : new Date(time).toISOString());
    return {
      duration: job.finished ? (job.end - job.start) / 1000 : 0,
      endTime: iso(job.end),
      error: job.error,
      executeId: this.executeId,
      finished: job.finished,
      group: job.group,
      id: job.id,
      output: job.finished ? {} : null,
      startTime: iso(job.start),
      success: job.success,
    };
  }

  async request(url, { headers = {}, body } = {}) {
    if (this.down) {
      throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    }
    const method = new URL(url).pathname.replace(/^\//, '');
    const params = body ? JSON.parse(body) : {};
    this.requests.push({ method, params });
    const expected = `Basic ${Buffer.from(`${this.username}:${this.password}`).toString('base64')}`;
    if (this.auth === 'basic' && headers.Authorization !== expected) {
      return { status: 401, headers: {}, body: '401 Unauthorized\n' };
    }
    if (this.auth === 'unset' && method !== 'core/stats' && method !== 'core/version') {
      return json(403, {
        error: `authentication must be set up on the rc server to use "${method}" or the --rc-no-auth flag must be in use`,
        input: params,
        path: method,
        status: 403,
      });
    }
    const known = [
      'core/version',
      'core/stats',
      'job/list',
      'job/status',
      'config/listremotes',
      'operations/about',
      'sync/copy',
      'sync/sync',
    ];
    if (!known.includes(method)) {
      return json(404, { error: `couldn't find method "${method}"`, input: params, path: method });
    }
    const async = (method === 'sync/copy' || method === 'sync/sync') && params._async === true;
    // A call answered late (an "about" of a slow cloud) runs on in rclone.
    const id = this.newJob({ running: async || this.slow.has(method), group: params._group });
    const fail = (error) => json(500, { error, input: params, path: method, status: 500 }, id);

    switch (method) {
      case 'core/version':
        return json(200, { version: this.version, decomposed: [1, 76, 1] }, id);
      case 'core/stats': {
        if (params.group) {
          const job = [...this.jobs.values()].find((item) => item.group === params.group);
          return json(200, job?.stats ?? zeroStats(), id);
        }
        const stats = { ...this.global };
        if (this.transferring.length > 0) {
          stats.transferring = this.transferring;
        }
        return json(200, stats, id);
      }
      case 'job/list': {
        const jobs = this.liveJobs();
        return json(
          200,
          {
            executeId: this.executeId,
            finishedIds: jobs.filter((job) => job.finished).map((job) => job.id),
            jobids: jobs.map((job) => job.id),
            runningIds: jobs.filter((job) => !job.finished).map((job) => job.id),
          },
          id,
        );
      }
      case 'job/status': {
        this.liveJobs();
        const job = this.jobs.get(params.jobid);
        return job ? json(200, this.status(job), id) : fail('job not found');
      }
      case 'config/listremotes':
        return json(200, { remotes: [...this.remotes.keys()] }, id);
      case 'operations/about': {
        const name = String(params.fs).replace(/:.*$/, '');
        const remote = this.remotes.get(name);
        if (!remote) {
          return fail(`didn't find section in config file ("${name}")`);
        }
        if (remote.unsupported) {
          return fail(`${remote.unsupported} doesn't support about`);
        }
        if (remote.error) {
          return fail(remote.error);
        }
        if (remote.hang) {
          // A cloud that does not answer: the call times out on our side,
          // its job runs on in rclone.
          throw Object.assign(new Error('Timeout'), { code: 'ETIMEDOUT' });
        }
        return json(200, remote.about, id);
      }
      default:
        // sync/copy, sync/sync: synchronous calls are not used by the integration.
        // rclone before 1.72 answers the job id alone.
        return json(
          200,
          this.startWithoutRun ? { jobid: id } : { executeId: this.executeId, jobid: id },
          id,
        );
    }
  }
}
