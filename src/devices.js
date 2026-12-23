// -----------------------------------------------------------------------------
// The Gladys devices, proposed in the Discovery tab (the user adds the ones to
// follow, nothing is created on their behalf):
//
//   - one "Rclone" device for the remote control:
//       transferring   input/binary         1 while a file is transferred or a
//                                           job runs
//       speed          datarate/rate (MB/s) current speed of the transfers
//       transferred    data/size (MB)       bytes transferred since rclone
//                                           started
//       errors         counter-sensor       errors since rclone started
//       running_jobs   counter-sensor       copies and syncs running
//       last_job       text/text            "OK · 23/12 15:03 · Photos"
//
//   - one device per remote whose backend tells its space (operations/about:
//     Google Drive, OneDrive, Dropbox, a local disk… not S3), identified by a
//     hash of the remote name; only the values its backend gives:
//       used, free, total   data/size (GB)
//
// Published with should_poll: false: the integration reads rclone on its own
// timer (src/hub.js).
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const SERVER_TYPE = 'server';
export const SERVER_ID = 'main';
export const REMOTE_TYPE = 'remote';
export const MODEL = 'rclone';

// Suffixes of the feature external ids: permanent once published.
export const SERVER_KEYS = Object.freeze({
  TRANSFERRING: 'transferring',
  SPEED: 'speed',
  TRANSFERRED: 'transferred',
  ERRORS: 'errors',
  RUNNING_JOBS: 'running_jobs',
  LAST_JOB: 'last_job',
});

export const SPACE_KEYS = Object.freeze({
  USED: 'used',
  FREE: 'free',
  TOTAL: 'total',
});

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
export const NAMES = {
  en: {
    [SERVER_KEYS.TRANSFERRING]: 'Transfer in progress',
    [SERVER_KEYS.SPEED]: 'Speed',
    [SERVER_KEYS.TRANSFERRED]: 'Transferred',
    [SERVER_KEYS.ERRORS]: 'Errors',
    [SERVER_KEYS.RUNNING_JOBS]: 'Jobs running',
    [SERVER_KEYS.LAST_JOB]: 'Last job',
    [SPACE_KEYS.USED]: 'Used space',
    [SPACE_KEYS.FREE]: 'Free space',
    [SPACE_KEYS.TOTAL]: 'Total space',
  },
  fr: {
    [SERVER_KEYS.TRANSFERRING]: 'Transfert en cours',
    [SERVER_KEYS.SPEED]: 'Vitesse',
    [SERVER_KEYS.TRANSFERRED]: 'Transféré',
    [SERVER_KEYS.ERRORS]: 'Erreurs',
    [SERVER_KEYS.RUNNING_JOBS]: 'Tâches en cours',
    [SERVER_KEYS.LAST_JOB]: 'Dernière tâche',
    [SPACE_KEYS.USED]: 'Espace utilisé',
    [SPACE_KEYS.FREE]: 'Espace libre',
    [SPACE_KEYS.TOTAL]: 'Espace total',
  },
  de: {
    [SERVER_KEYS.TRANSFERRING]: 'Übertragung läuft',
    [SERVER_KEYS.SPEED]: 'Geschwindigkeit',
    [SERVER_KEYS.TRANSFERRED]: 'Übertragen',
    [SERVER_KEYS.ERRORS]: 'Fehler',
    [SERVER_KEYS.RUNNING_JOBS]: 'Laufende Aufträge',
    [SERVER_KEYS.LAST_JOB]: 'Letzter Auftrag',
    [SPACE_KEYS.USED]: 'Belegter Speicher',
    [SPACE_KEYS.FREE]: 'Freier Speicher',
    [SPACE_KEYS.TOTAL]: 'Gesamtspeicher',
  },
  es: {
    [SERVER_KEYS.TRANSFERRING]: 'Transferencia en curso',
    [SERVER_KEYS.SPEED]: 'Velocidad',
    [SERVER_KEYS.TRANSFERRED]: 'Transferido',
    [SERVER_KEYS.ERRORS]: 'Errores',
    [SERVER_KEYS.RUNNING_JOBS]: 'Tareas en curso',
    [SERVER_KEYS.LAST_JOB]: 'Última tarea',
    [SPACE_KEYS.USED]: 'Espacio usado',
    [SPACE_KEYS.FREE]: 'Espacio libre',
    [SPACE_KEYS.TOTAL]: 'Espacio total',
  },
};

// Display bounds (the core never applies them on write).
export const MAX_SPEED_MBPS = 100_000;
export const MAX_SIZE_MB = 1_000_000_000_000;
export const MAX_SPACE_GB = 1_000_000_000;
export const MAX_COUNT = 1_000_000_000;

export const serverIds = (gladys) => gladys.externalIds(SERVER_TYPE, SERVER_ID);

/**
 * The id of a remote in Gladys: a hash of its name (a name may hold spaces
 * and dots, and external ids are forever).
 */
export const remoteId = (name) => createHash('sha256').update(name).digest('hex').slice(0, 16);
export const remoteIds = (gladys, name) => gladys.externalIds(REMOTE_TYPE, remoteId(name));

const sensor = (name, externalId, category, type, extra) => ({
  name,
  external_id: externalId,
  category,
  type,
  read_only: true,
  has_feedback: false,
  ...extra,
});

const counter = (name, externalId) =>
  sensor(
    name,
    externalId,
    DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
    DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
    { keep_history: true, min: 0, max: MAX_COUNT },
  );

const size = (name, externalId, unit, max) =>
  sensor(name, externalId, DEVICE_FEATURE_CATEGORIES.DATA, DEVICE_FEATURE_TYPES.DATA.SIZE, {
    unit,
    keep_history: true,
    min: 0,
    max,
  });

/** The discovery payload of the remote control. */
export function buildServerDevice(gladys, language = 'en') {
  const ids = serverIds(gladys);
  const names = NAMES[language] ?? NAMES.en;
  const feature = (key) => ids.feature(key);
  return {
    name: 'Rclone',
    external_id: ids.device,
    model: MODEL,
    should_poll: false,
    params: [],
    features: [
      sensor(
        names[SERVER_KEYS.TRANSFERRING],
        feature(SERVER_KEYS.TRANSFERRING),
        DEVICE_FEATURE_CATEGORIES.INPUT,
        DEVICE_FEATURE_TYPES.SENSOR.BINARY,
        { keep_history: true, min: 0, max: 1 },
      ),
      sensor(
        names[SERVER_KEYS.SPEED],
        feature(SERVER_KEYS.SPEED),
        DEVICE_FEATURE_CATEGORIES.DATARATE,
        DEVICE_FEATURE_TYPES.DATARATE.RATE,
        {
          unit: DEVICE_FEATURE_UNITS.MEGABYTES_PER_SECOND,
          keep_history: true,
          min: 0,
          max: MAX_SPEED_MBPS,
        },
      ),
      size(
        names[SERVER_KEYS.TRANSFERRED],
        feature(SERVER_KEYS.TRANSFERRED),
        DEVICE_FEATURE_UNITS.MEGABYTE,
        MAX_SIZE_MB,
      ),
      counter(names[SERVER_KEYS.ERRORS], feature(SERVER_KEYS.ERRORS)),
      counter(names[SERVER_KEYS.RUNNING_JOBS], feature(SERVER_KEYS.RUNNING_JOBS)),
      sensor(
        names[SERVER_KEYS.LAST_JOB],
        feature(SERVER_KEYS.LAST_JOB),
        DEVICE_FEATURE_CATEGORIES.TEXT,
        DEVICE_FEATURE_TYPES.TEXT.TEXT,
        { keep_history: false, min: 0, max: 0 },
      ),
    ],
  };
}

/** The space values a remote gives, in the order of SPACE_KEYS. */
export const spaceKeys = (space) =>
  Object.values(SPACE_KEYS).filter((key) => space?.[key] !== null && space?.[key] !== undefined);

/**
 * The discovery payload of a remote, null when its backend gives no space.
 * @param {{ name: string, space: { used, free, total } }} remote
 */
export function buildRemoteDevice(gladys, remote, language = 'en') {
  const keys = spaceKeys(remote.space);
  if (keys.length === 0) {
    return null;
  }
  const ids = remoteIds(gladys, remote.name);
  const names = NAMES[language] ?? NAMES.en;
  return {
    name: `Rclone ${remote.name}`.slice(0, 255),
    external_id: ids.device,
    model: MODEL,
    should_poll: false,
    params: [{ name: 'REMOTE', value: remote.name.slice(0, 255) }],
    features: keys.map((key) =>
      size(names[key], ids.feature(key), DEVICE_FEATURE_UNITS.GIGABYTE, MAX_SPACE_GB),
    ),
  };
}

const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

/**
 * The values of the remote control device:
 * `{ key, device_feature_external_id, state|text }`.
 * @param {object} view { stats, runningJobs, lastJobText }
 */
export function serverValues(gladys, { stats, runningJobs, lastJobText }) {
  const ids = serverIds(gladys);
  const values = [
    { key: SERVER_KEYS.TRANSFERRING, state: stats.transferring > 0 || runningJobs > 0 ? 1 : 0 },
    { key: SERVER_KEYS.SPEED, state: Math.min(round(stats.speed / 1e6, 2), MAX_SPEED_MBPS) },
    { key: SERVER_KEYS.TRANSFERRED, state: Math.min(round(stats.bytes / 1e6, 1), MAX_SIZE_MB) },
    { key: SERVER_KEYS.ERRORS, state: Math.min(stats.errors, MAX_COUNT) },
    { key: SERVER_KEYS.RUNNING_JOBS, state: Math.min(runningJobs, MAX_COUNT) },
    { key: SERVER_KEYS.LAST_JOB, text: lastJobText },
  ];
  return values.map(({ key, ...value }) => ({
    key,
    device_feature_external_id: ids.feature(key),
    ...value,
  }));
}

/** The values of a remote: the space its backend gives, in GB. */
export function remoteValues(gladys, remote) {
  const ids = remoteIds(gladys, remote.name);
  return spaceKeys(remote.space).map((key) => ({
    key,
    device_feature_external_id: ids.feature(key),
    state: Math.min(round(remote.space[key] / 1e9, 2), MAX_SPACE_GB),
  }));
}
