// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
//
// One rclone remote control server (`rclone rcd`, or any rclone command run
// with `--rc`), reached with the --rc-user / --rc-pass of its Basic
// authentication, and up to three transfers (copy or sync) a scene or the
// widget can start.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Refresh intervals offered in the configuration, in seconds. rclone forgets
// a finished job after a minute (--rc-job-expire-duration): beyond that, a
// job started elsewhere and ended between two reads is not seen.
export const POLL_INTERVALS = ['30', '60', '300'];

export const MODES = ['copy', 'sync'];
export const TRANSFER_SLOTS = ['1', '2', '3'];

export const DEFAULT_PORT = 5572;

const transferDefaults = Object.fromEntries(
  TRANSFER_SLOTS.flatMap((slot) => [
    [`transfer_${slot}_name`, ''],
    [`transfer_${slot}_mode`, 'copy'],
    [`transfer_${slot}_source`, ''],
    [`transfer_${slot}_destination`, ''],
  ]),
);

export const DEFAULT_CONFIG = {
  url: '',
  username: '',
  password: '',
  poll_interval: '60',
  language: 'fr',
  allow_sync: false,
  ...transferDefaults,
};

// The rclone web GUI is served under /#/…: a URL copied from the browser
// points at it, the API lives at the root.
const GUI_PATH = /\/#.*$/;

/**
 * Parse the address typed by the user into a base URL: a bare host or IP
 * (`192.0.2.10`, port 5572 then), or a URL (`http://192.0.2.10:5572/`).
 * HTTP by default for a bare host. A path is kept (a server behind a reverse
 * proxy sub-path, or --rc-baseurl).
 * @param {unknown} raw
 * @returns {string|null} `http(s)://host[:port][/path]`, null when unusable
 */
export function parseServerUrl(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const text = raw.trim().replace(GUI_PATH, '');
  if (!text) {
    return null;
  }
  const bare = !/^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  let url;
  try {
    url = new URL(bare ? `http://${text}` : text);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) {
    return null;
  }
  // Credentials in the address would end up in the logs.
  if (url.username || url.password) {
    return null;
  }
  if (bare && !url.port) {
    url.port = String(DEFAULT_PORT);
  }
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

/** Host part shown to the user (no scheme). */
export const hostOf = (url) => url.replace(/^https?:\/\//, '');

// A source or a destination: one line, as rclone takes it ("remote:path",
// "/local/path").
const location = (value) =>
  typeof value === 'string' && !/[\r\n]/.test(value) ? value.trim() : '';

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const text = (key) => (typeof source[key] === 'string' ? source[key].trim() : '');
  const typed = text('url');
  const pollInterval = POLL_INTERVALS.includes(String(source.poll_interval))
    ? String(source.poll_interval)
    : DEFAULT_CONFIG.poll_interval;
  const transfers = TRANSFER_SLOTS.map((slot) => {
    const from = location(source[`transfer_${slot}_source`]);
    const to = location(source[`transfer_${slot}_destination`]);
    const mode = MODES.includes(source[`transfer_${slot}_mode`])
      ? source[`transfer_${slot}_mode`]
      : DEFAULT_CONFIG[`transfer_${slot}_mode`];
    return {
      slot,
      name: text(`transfer_${slot}_name`).slice(0, 40) || null,
      mode,
      source: from,
      destination: to,
      configured: Boolean(from && to),
    };
  });
  return {
    url: typed ? parseServerUrl(typed) : null,
    urlTyped: Boolean(typed),
    username: text('username'),
    // Never trimmed: a password may end with a space.
    password: typeof source.password === 'string' ? source.password : '',
    pollIntervalMs: Number(pollInterval) * 1000,
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
    allowSync: source.allow_sync === true || source.allow_sync === 'true',
    transfers,
  };
}
