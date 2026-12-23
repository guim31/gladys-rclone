// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget (src/widgets.js):
// connection status, errors, job states, the "Test the connection" report,
// scene results and errors, dates and sizes. Four languages, the four of the
// Gladys interface; German says "du", Spanish "usted". test/i18n.test.js
// checks every table.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './rclone/client.js';

/**
 * A failure shown in red by Gladys (an action, a scene action, a widget
 * button): its message is the multi-language object, the language picked by
 * Gladys. What a handler returns is shown in green: only real successes.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  noUrl: {
    en: 'Enter the address of the rclone remote control in the configuration.',
    fr: "Saisissez l'adresse du contrôle à distance de rclone dans la configuration.",
    de: 'Gib die Adresse der rclone-Fernsteuerung in der Konfiguration ein.',
    es: 'Introduzca la dirección del control remoto de rclone en la configuración.',
  },
  invalidUrl: {
    en: 'Address not understood, e.g. http://192.168.1.2:5572',
    fr: 'Adresse incomprise, ex. http://192.168.1.2:5572',
    de: 'Adresse nicht verstanden, z. B. http://192.168.1.2:5572',
    es: 'Dirección no válida, p. ej. http://192.168.1.2:5572',
  },
};

// One short explanation per error kind (src/rclone/client.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'rclone does not answer',
    fr: 'rclone ne répond pas',
    de: 'rclone antwortet nicht',
    es: 'rclone no responde',
  },
  [ERROR_KINDS.TLS]: {
    en: 'certificate refused: use a certificate of a known authority, or http://',
    fr: "certificat refusé : utilisez un certificat d'une autorité reconnue, ou http://",
    de: 'Zertifikat abgelehnt: Nutze ein Zertifikat einer bekannten Stelle oder http://',
    es: 'certificado rechazado: use un certificado de una autoridad reconocida, o http://',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'username or password refused by rclone',
    fr: "nom d'utilisateur ou mot de passe refusé par rclone",
    de: 'Benutzername oder Passwort von rclone abgelehnt',
    es: 'usuario o contraseña rechazados por rclone',
  },
  [ERROR_KINDS.NO_AUTH]: {
    en: 'start rclone with --rc-user and --rc-pass (or --rc-no-auth)',
    fr: 'lancez rclone avec --rc-user et --rc-pass (ou --rc-no-auth)',
    de: 'starte rclone mit --rc-user und --rc-pass (oder --rc-no-auth)',
    es: 'inicie rclone con --rc-user y --rc-pass (o --rc-no-auth)',
  },
  [ERROR_KINDS.NOT_RCLONE]: {
    en: 'no rclone remote control at this address',
    fr: 'aucun contrôle à distance rclone à cette adresse',
    de: 'keine rclone-Fernsteuerung unter dieser Adresse',
    es: 'no hay ningún control remoto de rclone en esta dirección',
  },
  [ERROR_KINDS.REDIRECT]: {
    en: 'the address redirects: enter the final address',
    fr: "l'adresse redirige : saisissez l'adresse finale",
    de: 'die Adresse leitet um: Gib die endgültige Adresse ein',
    es: 'la dirección redirige: introduzca la dirección final',
  },
  [ERROR_KINDS.RCLONE]: {
    en: 'rclone refused the request',
    fr: 'rclone a refusé la demande',
    de: 'rclone hat die Anfrage abgelehnt',
    es: 'rclone rechazó la solicitud',
  },
  [ERROR_KINDS.HTTP]: {
    en: 'unexpected answer, see the logs',
    fr: 'réponse inattendue, voir les logs',
    de: 'unerwartete Antwort, sieh in den Protokollen nach',
    es: 'respuesta inesperada, consulte los registros',
  },
};

// The end of a job, in words (feature "Last job", widget row).
export const JOB_TEXT = {
  succeeded: { en: 'OK', fr: 'Réussie', de: 'Erfolgreich', es: 'Correcta' },
  failed: { en: 'Failed', fr: 'En échec', de: 'Fehlgeschlagen', es: 'Fallida' },
  none: { en: 'No job yet', fr: 'Aucune tâche', de: 'Noch kein Auftrag', es: 'Ninguna tarea' },
};

// Name of a transfer without a name in the configuration ("Transfer 2"), and
// of a job started elsewhere than Gladys ("rclone job 42").
export const NAME_TEXT = {
  transfer: { en: 'Transfer', fr: 'Transfert', de: 'Übertragung', es: 'Transferencia' },
  job: { en: 'rclone job', fr: 'Tâche rclone', de: 'rclone-Auftrag', es: 'Tarea de rclone' },
};

// The message of "A job fails" when rclone restarted while the job ran.
export const RESTARTED_TEXT = {
  en: 'rclone restarted during the job',
  fr: 'rclone a redémarré pendant la tâche',
  de: 'rclone wurde während des Auftrags neu gestartet',
  es: 'rclone se reinició durante la tarea',
};

// The "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    ok: (version) => `Connected to rclone ${version}`,
    remotes: (count) => `${count} remote(s)`,
    running: (count) => `${count} job(s) running`,
  },
  fr: {
    ok: (version) => `Connecté à rclone ${version}`,
    remotes: (count) => `${count} distant(s)`,
    running: (count) => `${count} tâche(s) en cours`,
  },
  de: {
    ok: (version) => `Verbunden mit rclone ${version}`,
    remotes: (count) => `${count} Remote(s)`,
    running: (count) => `aktive Aufträge: ${count}`,
  },
  es: {
    ok: (version) => `Conectado a rclone ${version}`,
    remotes: (count) => `${count} remoto(s)`,
    running: (count) => `${count} tarea(s) en curso`,
  },
};

// Errors of the scene action and of the widget buttons (shown in red).
export const ACTION_TEXT = {
  unknownTransfer: {
    en: 'Choose transfer 1, 2 or 3.',
    fr: 'Choisissez le transfert 1, 2 ou 3.',
    de: 'Wähle Übertragung 1, 2 oder 3.',
    es: 'Elija la transferencia 1, 2 o 3.',
  },
  notConfigured: {
    en: 'This transfer has no source or no destination in the configuration of the integration.',
    fr: "Ce transfert n'a pas de source ou pas de destination dans la configuration de l'intégration.",
    de: 'Diese Übertragung hat keine Quelle oder kein Ziel in der Konfiguration der Integration.',
    es: 'Esta transferencia no tiene origen o destino en la configuración de la integración.',
  },
  syncDisabled: {
    en: 'Sync is disabled in the configuration: it deletes files at the destination. Enable "Allow sync" first.',
    fr: "La synchro est désactivée dans la configuration : elle supprime des fichiers à destination. Activez d'abord « Autoriser la synchro ».",
    de: 'Synchronisieren ist in der Konfiguration deaktiviert: Es löscht Dateien am Ziel. Aktiviere zuerst „Synchronisieren erlauben“.',
    es: 'La sincronización está desactivada en la configuración: elimina archivos en el destino. Active primero «Permitir sincronizar».',
  },
  changed: {
    en: 'This transfer changed in the configuration: refresh the dashboard.',
    fr: 'Ce transfert a changé dans la configuration : actualisez le tableau de bord.',
    de: 'Diese Übertragung wurde in der Konfiguration geändert: Aktualisiere das Dashboard.',
    es: 'Esta transferencia cambió en la configuración: actualice el panel.',
  },
  alreadyRunning: {
    en: 'This transfer is already running.',
    fr: 'Ce transfert est déjà en cours.',
    de: 'Diese Übertragung läuft bereits.',
    es: 'Esta transferencia ya está en curso.',
  },
};

// The green message of a widget button that started a transfer.
export const STARTED_TEXT = {
  en: (name) => `Started: ${name}`,
  fr: (name) => `Lancé : ${name}`,
  de: (name) => `Gestartet: ${name}`,
  es: (name) => `Iniciado: ${name}`,
};

export const LANGUAGE_FALLBACK = 'en';

const LOCALES = { en: 'en-GB', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };
const formats = new Map();

/**
 * A date as day/month hours:minutes, in the time zone of Gladys (the
 * supervisor injects TZ).
 */
export function formatTime(time, language) {
  const locale = LOCALES[language] ?? LOCALES.en;
  if (!formats.has(locale)) {
    formats.set(
      locale,
      new Intl.DateTimeFormat(locale, {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
    );
  }
  return formats.get(locale).format(new Date(time));
}

/** "1.2 GB" (decimal units, as Gladys shows them). */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}

/** "Name: text", with the space French puts before a colon. */
export const labelled = (name, text, language) =>
  `${name}${language === 'fr' ? ' : ' : ': '}${text}`;
export const pick = (text, language) => text[language] ?? text[LANGUAGE_FALLBACK];

/** The same text with a detail of rclone (English) after it, in every language. */
export function withDetail(text, detail) {
  if (!detail) {
    return text;
  }
  return Object.fromEntries(
    Object.entries(text).map(([language, value]) => [
      language,
      labelled(value, detail, language).slice(0, 200),
    ]),
  );
}
