# Rclone for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that connects Gladys to the remote control of [rclone](https://rclone.org/)
(`rclone rcd`, or any rclone command run with `--rc`): what rclone transfers,
the space left on your remotes, and copies or syncs started from a scene.

- **One "Rclone" device**: transfer in progress, current speed, data
  transferred and errors since rclone started, jobs running, last job.
- **One device per remote** whose storage tells its space (Google Drive,
  OneDrive, Dropbox, a local disk…): used, free and total space.
- **Scene triggers**: a job succeeds, a job fails (with the error message of
  rclone) — the copies and syncs started from Gladys, and the jobs started
  elsewhere that a read sees running.
- **Scene action**: start one of three transfers (source, destination, copy
  or sync) defined in the configuration, in the background. A sync, which
  deletes at the destination, only starts once allowed in the configuration.
- **Dashboard widget**: jobs running, speed, last job, free space of each
  remote, a button per transfer (a sync only when allowed, with a confirmation).
- Texts in English, French, German and Spanish.

Tested against a real rclone 1.76 (Docker image `rclone/rclone`, `rclone rcd`
with two local remotes and an S3 remote): copies and syncs started from a scene
and from the widget, a sync followed while it runs, a job started by another
client, a copy whose folder does not exist, rclone restarted during a job, a
wrong password and an address with nothing behind it. Developed without a real
Gladys: feedback welcome on
[the issues](https://github.com/guim31/gladys-rclone/issues).

## Requirements

- Gladys Assistant 5.1.0 or later.
- A recent rclone (tested with 1.76) started with its remote control,
  reachable from the Gladys machine (port 5572 by default), with
  `--rc-user` and `--rc-pass`:
  `rclone rcd --rc-addr=0.0.0.0:5572 --rc-user=gladys --rc-pass=…`

## Installation

In Gladys, open **Integrations → Install from GitHub** and enter
`https://github.com/guim31/gladys-rclone`. Then open its configuration, enter
the address of the remote control, its username and password, define up to
three transfers, and add the devices from the Discover tab.

The full guide: [docs/en.md](docs/en.md) (also in
[French](docs/fr.md), [German](docs/de.md) and [Spanish](docs/es.md)).

## How it works

The container calls the remote control API of rclone (a JSON POST per method,
Basic authentication) every minute by default, every 10 seconds while a job
runs: `job/list`, `core/stats`, `job/status` and `core/stats` of a job that
ended; `config/listremotes` and `operations/about` of each remote every 30
minutes, after a job and on "Search" (the space asks the storage itself, a
cloud API for most). It publishes the states of the devices added to Gladys
when they change, and fires the scene events when a job ends. A transfer is
started with `sync/copy` or `sync/sync` and `_async`: the action answers at
once with the job id. Nothing is written to `/data`. Redirects are not
followed, so the credentials are never sent to another host.

## Limits

- One rclone per configuration, three transfers.
- rclone forgets a finished job after a minute (`--rc-job-expire-duration`):
  a job started elsewhere than Gladys and shorter than the refresh interval
  may go unnoticed.
- rclone keeps its jobs and totals in memory: they start again from zero when
  it restarts, and a job interrupted then is announced as failed.
- The integration does not configure rclone nor its remotes, and does not stop
  a job.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

See [CLAUDE.md](CLAUDE.md) for the project rules and the notes on the rclone
API.

## Credits

- [rclone](https://github.com/rclone/rclone) by Nick Craig-Wood and its
  contributors (MIT): the API answers in `test/fixtures/rclone` come from its
  Docker image. The logo on the cover is the rclone logo, designed by Andreas
  Chlupka, from the rclone repository (`graphics/logo`).
- Built from the official
  [Gladys integration template](https://github.com/GladysAssistant/integration-template-js)
  and on the architecture of
  [gladys-kopia](https://github.com/guim31/gladys-kopia).

Not affiliated with rclone or its authors.

## License

Apache-2.0, see [LICENSE](LICENSE).
