# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Added

- First version: the remote control of rclone (`rclone rcd`, or any rclone
  command run with `--rc`) in Gladys, with Basic authentication.
- An "Rclone" device: transfer in progress, current speed, data transferred
  and errors since rclone started, jobs running, last job.
- A device per remote whose storage tells its space (Google Drive, OneDrive,
  Dropbox, a local disk…): used, free and total space.
- Scene triggers "A job succeeds" and "A job fails" (with the error message of
  rclone), for the transfers started from Gladys and the jobs started
  elsewhere that a read sees running; a job lost when rclone restarts counts
  as failed.
- Scene action "Start a transfer": up to three copies or syncs defined in the
  configuration, started in the background. A sync, which deletes at the
  destination, only starts once "Allow sync" is enabled (off by default).
- Dashboard widget: jobs running, speed, last job, free space of each remote,
  a button per transfer (a sync only when allowed, with a confirmation), Refresh.
- "Test the connection" action; texts and documentation in English, French,
  German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-rclone/commits/main
