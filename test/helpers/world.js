// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a fake rclone and a manual
// clock, with the integration wired on top through registerHandlers. No
// timer runs unless asked: the tests read rclone with `world.hub.pollNow()`.
// (Adapted from guim31/gladys-kopia.)
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { BASE, FakeRclone, PASSWORD, USERNAME } from './fakeRclone.js';

// The integration logs every change; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export const START = Date.UTC(2026, 11, 23, 10, 0, 0);

/** A manual clock, shared by the hub, the fake and the tests. */
export function createClock(start = START) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

/** Transfer 1 a copy named "Photos", transfer 2 a sync without name, 3 empty. */
export const baseConfig = (extra = {}) => ({
  url: BASE,
  username: USERNAME,
  password: PASSWORD,
  language: 'en',
  transfer_1_name: 'Photos',
  transfer_1_mode: 'copy',
  transfer_1_source: '/srv/photos',
  transfer_1_destination: 'alpha:Backup/photos',
  transfer_2_mode: 'sync',
  transfer_2_source: '/srv/documents',
  transfer_2_destination: 'beta:documents',
  ...extra,
});

export async function createWorld({
  clock = createClock(),
  rclone = new FakeRclone({ now: clock.now }),
  config = baseConfig(),
  devices = [],
  connect = true,
  timings = {},
  timers = false,
} = {}) {
  const gladys = createFakeGladys({ config, devices });
  const app = registerHandlers(gladys, {
    request: rclone.request,
    timers,
    timings,
    now: clock.now,
  });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return { gladys, fake: gladys.fake, rclone, app, hub: app.hub, clock };
}

/** Add discovered devices in Gladys, as the user would (all by default). */
export async function createDevices(world, filter = () => true) {
  for (const device of world.fake.discoveredDevices.filter(filter)) {
    await world.fake.deviceCreated(device);
  }
}

/** Let the reads started in the background (after a start) settle. */
export async function settle() {
  for (let i = 0; i < 30; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

export { BASE, FakeRclone, PASSWORD, USERNAME };
