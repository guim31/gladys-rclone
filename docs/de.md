# Rclone

[rclone](https://rclone.org/) kopiert und synchronisiert Dateien zwischen
deinen Festplatten und rund 70 Cloud-Speichern (Google Drive, OneDrive,
Dropbox, S3, ein NAS…). Diese Integration verbindet Gladys mit der
**Fernsteuerung** von rclone: Ein Gerät zeigt, ob eine Übertragung läuft, ihre
Geschwindigkeit, was übertragen wurde, die Fehler und den letzten Auftrag;
jedes Remote, dessen Speicher seinen Platz angibt, wird ein Gerät mit
belegtem, freiem und gesamtem Speicher. Szenen können reagieren, wenn ein
Auftrag gelingt oder fehlschlägt, eine Szene oder das Dashboard kann eine von
drei Übertragungen starten, die du festlegst, und ein Widget fasst alles
zusammen.

Getestet mit einem echten rclone 1.76 (Docker-Image `rclone/rclone`,
`rclone rcd` mit zwei lokalen Remotes und einem S3-Remote): Kopien und
Synchronisierungen aus einer Szene und aus dem Widget, eine laufend verfolgte
Synchronisierung, ein von einem anderen Client gestarteter Auftrag, eine Kopie
mit fehlendem Ordner, rclone während eines Auftrags neu gestartet, ein falsches
Passwort und eine Adresse ohne Antwort. Ohne echtes Gladys entwickelt: Feedback
willkommen in [den Issues](https://github.com/guim31/gladys-rclone/issues).

## Was du brauchst

- Gladys Assistant 5.1.0 oder neuer.
- Ein aktuelles rclone (getestet mit 1.76), mit seiner Fernsteuerung gestartet
  und vom Gladys-Rechner erreichbar (standardmäßig Port 5572), zum Beispiel:

  ```
  rclone rcd --rc-addr=0.0.0.0:5572 --rc-user=gladys --rc-pass=…
  ```

  `rclone rcd` stellt nur die Fernsteuerung bereit. Jeder andere rclone-Befehl
  bietet sie mit `--rc` ebenfalls an (zum Beispiel
  `rclone mount … --rc --rc-addr=…`): Die Integration zeigt dann die
  Übertragungen dieses Befehls. Das Docker-Image `rclone/rclone` nimmt
  dieselben Optionen.

- Die in rclone eingerichteten Remotes (`rclone config`): Die Integration
  nutzt sie, sie legt sie nicht an.

Die Integration liest rclone standardmäßig jede Minute (alle 10 Sekunden,
während ein Auftrag läuft) und den Speicher der Remotes alle 30 Minuten: Der
Speicher fragt den Dienst selbst ab, meist eine Cloud-API, und zählt zu dessen
Kontingent.

## Erste Schritte

### 1. Die Fernsteuerung starten

Ohne `--rc-user` und `--rc-pass` lehnt rclone die meisten Methoden ab; mit
`--rc-no-auth` kann jeder, der den Port erreicht, deine Remotes nutzen: nur in
einem vertrauenswürdigen Netz. Die Fernsteuerung spricht einfaches HTTP, außer
du gibst ihr ein Zertifikat (`--rc-cert`, `--rc-key`).

### 2. Die Integration einrichten

In Gladys, **Integrationen → Rclone → Konfiguration**:

- **rclone-Adresse**: zum Beispiel `http://192.168.1.2:5572`. Eine reine
  Adresse (`192.168.1.2`) bedeutet `http://` auf Port 5572.
- **Benutzername** und **Passwort**: `--rc-user` und `--rc-pass` von rclone.
  Leer mit `--rc-no-auth`.
- **Aktualisierungsintervall**: 30 Sekunden, 1 Minute (Standard) oder
  5 Minuten. rclone vergisst einen beendeten Auftrag nach einer Minute: Ein
  außerhalb von Gladys gestarteter Auftrag, der kürzer als das Intervall ist,
  kann unbemerkt bleiben.
- **Sprache der Namen**: Sprache der Funktionsnamen, des letzten Auftrags und
  der Szenen-Ergebnisse.

**Verbindung testen** liest rclone und fasst zusammen: Version, Anzahl der
Remotes und der laufenden Aufträge.

### 3. Die Übertragungen festlegen

Bis zu drei Übertragungen, jede mit:

- **Name**: auf dem Widget-Knopf und in den Szenen angezeigt („Übertragung 1“,
  wenn leer);
- **Modus**: _Kopie_ (löscht nichts) oder _Synchronisierung_ (macht das Ziel
  gleich der Quelle und löscht daher am Ziel die Dateien, die die Quelle nicht
  hat);
- **Quelle** und **Ziel**: so, wie rclone sie nimmt, `remote:Pfad`
  (`gdrive:Backup/fotos`) oder ein Pfad auf dem rclone-Rechner
  (`/srv/photos`).

Eine Synchronisierung startet nur, wenn **Synchronisieren erlauben**
eingeschaltet ist: standardmäßig aus.

### 4. Die Geräte anlegen

Lege im Tab **Entdecken** das Gerät „Rclone“ und die gewünschten Remotes an.
Die Szenen-Auslöser funktionieren, ohne etwas anzulegen.

## Die Geräte

Das Gerät „Rclone“:

| Funktion          | Wert                                                                |
| ----------------- | ------------------------------------------------------------------- |
| Übertragung läuft | 1, während eine Datei übertragen wird oder ein Auftrag läuft        |
| Geschwindigkeit   | aktuelle Geschwindigkeit der Übertragungen, in MB/s                 |
| Übertragen        | seit dem Start von rclone übertragene Daten, in MB                  |
| Fehler            | Fehler seit dem Start von rclone                                    |
| Laufende Aufträge | laufende Kopien und Synchronisierungen                              |
| Letzter Auftrag   | „Erfolgreich · 23.12. 15:03 · Photos“ oder „Fehlgeschlagen · … · …“ |

Jedes Remote, dessen Speicher seinen Platz angibt (Google Drive, OneDrive,
Dropbox, Box, pCloud, eine lokale Festplatte, SFTP mit `df`… weder S3 noch
Backblaze B2), nur mit den Werten, die sein Speicher liefert:

| Funktion          | Wert  |
| ----------------- | ----- |
| Belegter Speicher | in GB |
| Freier Speicher   | in GB |
| Gesamtspeicher    | in GB |

## Dashboard

Das Widget **Rclone** zeigt die **Laufende Aufträge** und die
**Geschwindigkeit**, den **Letzter Auftrag** (grün oder rot), den freien
Speicher jedes Remotes (orange unter 10 %), einen Knopf pro Übertragung (eine
Synchronisierung nur, wenn erlaubt, und sie fragt nach) und **Aktualisieren**. In seinen Einstellungen
kannst du die Remotes oder die Übertragungsknöpfe ausblenden.

## Szenen

### Auslöser

- **Ein Auftrag gelingt**: Eine Kopie oder Synchronisierung endet ohne Fehler.
  Informationen: Übertragung (1, 2, 3 oder `other` für einen anderswo
  gestarteten Auftrag), Name, Modus, Quelle, Ziel, Dauer in Sekunden,
  übertragene Dateien, übertragene Größe.
- **Ein Auftrag schlägt fehl**: Eine Kopie oder Synchronisierung endet mit
  einem Fehler oder geht verloren, weil rclone neu gestartet wurde.
  Informationen: die ersten sechs, die Fehlermeldung von rclone, die Anzahl
  der Fehler.

Jeder Auslöser lässt sich auf bestimmte Übertragungen oder auf die anderswo
gestarteten Aufträge beschränken (leer: alle).

Die außerhalb von Gladys gestarteten Aufträge (rclone-Weboberfläche, ein
Skript) zählen, wenn ein Lesevorgang sie laufen sieht; ein Auftrag, der endet,
ohne etwas zu übertragen, zu prüfen oder zu löschen (eine Dateiliste zum
Beispiel), wird nicht gemeldet.

### Aktionen

- **Übertragung starten**: startet Übertragung 1, 2 oder 3 im Hintergrund und
  liefert die Auftragsnummer und den Namen. Der Abschluss löst **Ein Auftrag
  gelingt** oder **Ein Auftrag schlägt fehl** aus. Abgelehnt (rot) für eine
  Übertragung ohne Quelle oder Ziel, eine Synchronisierung, solange
  **Synchronisieren erlauben** aus ist, oder eine bereits laufende
  Übertragung.

### Szenen-Ideen

- Jede Nacht um 2:00 → **Übertragung starten** „Photos“; **Ein Auftrag
  schlägt fehl** → eine Nachricht mit Name und Fehlermeldung senden.
- **Ein Auftrag gelingt** für Übertragung 2 → mit der übertragenen Größe
  benachrichtigen.
- Wenn niemand zu Hause ist, die Sicherung der Dokumente starten.

## Fehlerbehebung

- **„rclone antwortet nicht“**: Prüfe Adresse und Port vom Gladys-Rechner aus
  und dass rclone im Netz lauscht (`--rc-addr=0.0.0.0:5572`, nicht
  `localhost:5572`).
- **„Benutzername oder Passwort von rclone abgelehnt“**: Gib `--rc-user` und
  `--rc-pass` erneut ein.
- **„starte rclone mit --rc-user und --rc-pass (oder --rc-no-auth)“**: rclone
  läuft ohne Authentifizierung; ergänze sie in seinem Befehl.
- **Ein Auftrag schlägt mit „didn't find section in config file“ fehl**: Das
  Remote der Quelle oder des Ziels existiert nicht in der Konfiguration von
  rclone.
- **Ein Remote fehlt in „Entdecken“**: Sein Speicher gibt seinen Platz nicht
  an (S3, B2…) oder konnte nicht gelesen werden: Sieh in den Protokollen nach.
- **Ein anderswo gestarteter Auftrag wurde nicht gemeldet**: Er endete zwischen
  zwei Lesevorgängen; wähle ein kürzeres Aktualisierungsintervall.
- Für mehr Details setze die Variable `LOG_LEVEL` der Integration auf `debug`.

## Grenzen

- Ein rclone pro Integration, drei Übertragungen.
- Die Integration richtet weder rclone noch seine Remotes ein und hält keinen
  Auftrag an.
- Ein altes rclone, das seine laufenden Aufträge nicht auflistet
  (`runningIds` von `job/list`), lässt die Integration nur die selbst
  gestarteten Übertragungen verfolgen.
- rclone hält seine Aufträge und Summen im Speicher: Diese beginnen bei einem
  Neustart wieder bei null, und ein dabei unterbrochener Auftrag wird als
  fehlgeschlagen gemeldet.
- Nicht mit rclone verbunden. Melde ein Problem oder eine Idee in
  [den Issues](https://github.com/guim31/gladys-rclone/issues).
