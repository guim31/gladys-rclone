// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `rclone`.
//
// The use case: a glance at the wall tablet tells whether rclone is working,
// how the last job ended and how much room is left on the remotes; one tap
// starts a transfer of the configuration (a sync asks for a confirmation).
//
// Budget (8 components, 2 texts): two tiles (jobs running, speed), one text
// when rclone does not answer, one status list (the last job, then a row per
// remote that tells its space, nine at most), one button per transfer that
// can start (three at most; a sync only once allowed) and a Refresh button.
// The remotes and the transfer buttons can be hidden in the widget settings.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { spaceKeys } from './devices.js';
import { WIDGET_KEY } from './hub.js';
import {
  ActionFailure,
  ERROR_TEXT,
  JOB_TEXT,
  STARTED_TEXT,
  formatBytes,
  formatTime,
  pick,
} from './texts.js';

// Action keys of the buttons: permanent once published. The mode is in the
// key: a dashboard still showing a copy button never starts the sync the
// transfer became since (without the confirmation a sync button asks).
export const ACTIONS = Object.freeze({
  REFRESH: 'refresh',
  START: (transfer) => `${transfer.mode}_${transfer.slot}`,
});

export const MAX_REMOTE_ROWS = 9;

// Below this share of free space, a remote shows in orange.
const LOW_SPACE = 0.1;

export const TEXT = {
  pick: {
    en: 'Enter the address of the rclone remote control in the configuration of the integration.',
    fr: "Saisissez l'adresse du contrôle à distance de rclone dans la configuration de l'intégration.",
    de: 'Gib die Adresse der rclone-Fernsteuerung in der Konfiguration der Integration ein.',
    es: 'Introduzca la dirección del control remoto de rclone en la configuración de la integración.',
  },
  running: {
    en: 'Jobs running',
    fr: 'Tâches en cours',
    de: 'Laufende Aufträge',
    es: 'Tareas en curso',
  },
  speed: { en: 'Speed', fr: 'Vitesse', de: 'Geschwindigkeit', es: 'Velocidad' },
  lastJob: { en: 'Last job', fr: 'Dernière tâche', de: 'Letzter Auftrag', es: 'Última tarea' },
  free: { en: 'free', fr: 'libre', de: 'frei', es: 'libre' },
  unreadable: { en: 'Unreadable', fr: 'Illisible', de: 'Nicht lesbar', es: 'Ilegible' },
  more: { en: 'Others', fr: 'Autres', de: 'Weitere', es: 'Otros' },
  refresh: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
  refreshed: {
    en: 'rclone read again.',
    fr: 'rclone relu.',
    de: 'rclone neu gelesen.',
    es: 'rclone leído de nuevo.',
  },
};

const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

const shown = (setting) => setting !== false && setting !== 'false';

function message(text, language) {
  return {
    ttl_seconds: 300,
    components: [{ type: 'text', variant: 'body', text: pick(text, language) }],
  };
}

function lastJobRow(hub, language) {
  const last = hub.lastJob;
  if (!last) {
    return {
      label: pick(TEXT.lastJob, language),
      value: pick(JOB_TEXT.none, language),
      icon: 'circle',
      color: WIDGET_COLORS.NEUTRAL,
    };
  }
  return {
    label: fit(hub.lastJobName(language), 40),
    value: fit(
      `${pick(JOB_TEXT[last.success ? 'succeeded' : 'failed'], language)} · ${formatTime(last.at, language)}`,
      40,
    ),
    icon: last.success ? 'check-circle' : 'x-circle',
    color: last.success ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
  };
}

function remoteRow(remote, language) {
  if (remote.failed) {
    return {
      label: fit(remote.name, 40),
      value: pick(TEXT.unreadable, language),
      icon: 'alert-triangle',
      color: WIDGET_COLORS.DANGER,
    };
  }
  const { free, total, used } = remote.space;
  const low = free !== null && total ? free / total < LOW_SPACE : false;
  return {
    label: fit(remote.name, 40),
    value:
      free !== null
        ? `${formatBytes(free)} ${pick(TEXT.free, language)}`
        : formatBytes(used ?? total),
    icon: 'hard-drive',
    color: low ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
  };
}

async function get(hub, { settings = {}, language = 'en' }) {
  if (!hub.client) {
    return message(TEXT.pick, language);
  }
  const speed = hub.stats ? hub.stats.speed / 1e6 : 0;
  const components = [
    {
      type: 'value',
      value: hub.jobs.size,
      label: pick(TEXT.running, language),
      icon: 'activity',
      color: hub.jobs.size > 0 ? WIDGET_COLORS.INFO : WIDGET_COLORS.NEUTRAL,
    },
    {
      type: 'value',
      value: speed >= 10 ? Math.round(speed) : Math.round(speed * 10) / 10,
      unit: 'MB/s',
      label: pick(TEXT.speed, language),
      icon: 'zap',
      color: WIDGET_COLORS.NEUTRAL,
    },
  ];

  if (hub.error) {
    components.push({
      type: 'text',
      variant: 'body',
      text: pick(ERROR_TEXT[hub.error.kind], language),
    });
  }

  const items = [lastJobRow(hub, language)];
  if (shown(settings.show_remotes)) {
    const remotes = [...hub.remotes.values()]
      .filter((remote) => spaceKeys(remote.space).length > 0 || remote.failed)
      .sort((a, b) => a.name.localeCompare(b.name));
    const rows = remotes.length > MAX_REMOTE_ROWS ? remotes.slice(0, MAX_REMOTE_ROWS - 1) : remotes;
    items.push(...rows.map((remote) => remoteRow(remote, language)));
    if (remotes.length > rows.length) {
      items.push({
        label: pick(TEXT.more, language),
        value: `+${remotes.length - rows.length}`,
        icon: 'more-horizontal',
        color: WIDGET_COLORS.NEUTRAL,
      });
    }
  }
  components.push({ type: 'status', items });

  if (shown(settings.show_buttons)) {
    for (const transfer of hub.startableTransfers()) {
      const sync = transfer.mode === 'sync';
      components.push({
        type: 'button',
        label: fit(hub.transferName(transfer, language), 24),
        icon: sync ? 'repeat' : 'copy',
        style: 'secondary',
        // A sync deletes at the destination: the dashboard asks first.
        action: { key: ACTIONS.START(transfer), confirm: sync },
      });
    }
  }
  components.push({
    type: 'button',
    label: pick(TEXT.refresh, language),
    icon: 'refresh-cw',
    style: 'secondary',
    action: { key: ACTIONS.REFRESH },
  });

  // A job running moves: refresh sooner.
  return { ttl_seconds: hub.error || hub.jobs.size > 0 ? 15 : 120, components };
}

async function action(hub, { actionKey }) {
  if (actionKey === ACTIONS.REFRESH) {
    await hub.pollNow({ about: true });
    if (hub.error) {
      throw new ActionFailure(ERROR_TEXT[hub.error.kind]);
    }
    return { message: TEXT.refreshed };
  }
  const [, mode, slot] = /^(copy|sync)_([1-3])$/.exec(actionKey) ?? [];
  if (!slot) {
    throw new Error(`Unknown action ${actionKey}`);
  }
  const { transfer } = await hub.startTransfer(slot, { mode });
  return {
    message: Object.fromEntries(
      Object.entries(STARTED_TEXT).map(([language, text]) => [
        language,
        text(hub.transferName(transfer, language)),
      ]),
    ),
  };
}

export const WIDGETS = {
  [WIDGET_KEY]: { get, action },
};
