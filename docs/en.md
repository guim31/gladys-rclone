# Rclone

[rclone](https://rclone.org/) copies and syncs files between your disks and
some 70 cloud storages (Google Drive, OneDrive, Dropbox, S3, a NAS…). This
integration connects Gladys to the **remote control** of rclone: a device
shows whether a transfer is running, its speed, what was transferred, the
errors and the last job; each remote whose storage tells its space becomes a
device with its used, free and total space. Scenes can react when a job
succeeds or fails, a scene or the dashboard can start one of three transfers
you define, and a widget sums it all up.

Tested against a real rclone 1.76 (Docker image `rclone/rclone`, `rclone rcd`
with two local remotes and an S3 remote): copies and syncs started from a scene
and from the widget, a sync followed while it runs, a job started by another
client, a copy whose folder does not exist, rclone restarted during a job, a
wrong password and an address with nothing behind it. Developed without a real
Gladys: feedback welcome on
[the issues](https://github.com/guim31/gladys-rclone/issues).

## What you need

- Gladys Assistant 5.1.0 or later.
- A recent rclone (tested with 1.76), started with its remote control and
  reachable from the Gladys machine (port 5572 by default), for example:

  ```
  rclone rcd --rc-addr=0.0.0.0:5572 --rc-user=gladys --rc-pass=…
  ```

  `rclone rcd` serves the remote control alone. Any other rclone command takes
  it too with `--rc` (a `rclone mount … --rc --rc-addr=…` for example): the
  integration then shows the transfers of that command. The Docker image
  `rclone/rclone` takes the same options.

- The remotes configured in rclone (`rclone config`): the integration uses
  them, it does not create them.

The integration reads rclone every minute by default (every 10 seconds while a
job runs), and the space of the remotes every 30 minutes: the space asks the
storage itself, a cloud API for most, and counts towards its quotas.

## Getting started

### 1. Start the remote control

Without `--rc-user` and `--rc-pass`, rclone refuses most methods; with
`--rc-no-auth`, anybody who reaches the port can use your remotes: only on a
network you trust. The remote control speaks plain HTTP unless it is given a
certificate (`--rc-cert`, `--rc-key`).

### 2. Configure the integration

In Gladys, **Integrations → Rclone → Configuration**:

- **rclone address**: `http://192.168.1.2:5572` for example. A bare address
  (`192.168.1.2`) means `http://` on port 5572.
- **Username** and **Password**: the `--rc-user` and `--rc-pass` of rclone.
  Empty with `--rc-no-auth`.
- **Refresh interval**: 30 seconds, 1 minute (default) or 5 minutes. rclone
  forgets a finished job after a minute: a job started elsewhere than Gladys,
  shorter than the interval, may go unnoticed.
- **Language of the names**: language of the feature names, of the last job
  and of the scene results.

**Test the connection** reads rclone and sums up: its version, the number of
remotes and of jobs running.

### 3. Define the transfers

Up to three transfers, each with:

- **name**: shown on the widget button and in the scenes ("Transfer 1"
  when empty);
- **mode**: _Copy_ (deletes nothing) or _Sync_ (makes the destination
  identical to the source, and so deletes at the destination the files the
  source does not have);
- **source** and **destination**: as rclone takes them, `remote:path`
  (`gdrive:Backup/photos`) or a path on the machine of rclone (`/srv/photos`).

A sync only starts when **Allow sync** is enabled: off by default.

### 4. Add the devices

In the **Discover** tab, add the "Rclone" device and the remotes to follow.
Scene triggers work without adding anything.

## The devices

The "Rclone" device:

| Feature              | Value                                            |
| -------------------- | ------------------------------------------------ |
| Transfer in progress | 1 while a file is transferred or a job runs      |
| Speed                | current speed of the transfers, in MB/s          |
| Transferred          | data transferred since rclone started, in MB     |
| Errors               | errors since rclone started                      |
| Jobs running         | copies and syncs running                         |
| Last job             | "OK · 23/12 15:03 · Photos", or "Failed · … · …" |

Each remote whose storage tells its space (Google Drive, OneDrive, Dropbox,
Box, pCloud, a local disk, SFTP with `df`… not S3 nor Backblaze B2), only with
the values its storage gives:

| Feature     | Value |
| ----------- | ----- |
| Used space  | in GB |
| Free space  | in GB |
| Total space | in GB |

## Dashboard

The **Rclone** widget shows the **Jobs running** and the **Speed**, the
**Last job** (green or red), the free space of each remote (orange below 10 %),
one button per transfer (a sync only when allowed, and it asks for a
confirmation) and **Refresh**. Its
settings hide the remotes or the transfer buttons.

## Scenes

### Triggers

- **A job succeeds**: a copy or a sync ends without error. Information:
  transfer (1, 2, 3, or `other` for a job started elsewhere), name, mode, source,
  destination, duration in seconds, files transferred, size transferred.
- **A job fails**: a copy or a sync ends with an error, or is lost because
  rclone restarted. Information: the same first six, the error message of
  rclone, the number of errors.

Each trigger can be limited to some transfers, or to the jobs started
elsewhere (empty: any).

The jobs started elsewhere than Gladys (rclone GUI, a script) count when a read
sees them running; a job that ends without transferring, checking or deleting
anything (a listing, for example) is not announced.

### Actions

- **Start a transfer**: starts transfer 1, 2 or 3 in the background and gives
  the job id and the name. Its end fires **A job succeeds** or **A job fails**.
  Refused (in red) for a transfer without source or destination, a sync while
  **Allow sync** is off, or a transfer already running.

### Scene ideas

- Every night at 2:00 → **Start a transfer** "Photos"; **A job fails** → send
  a message with the name and the error message.
- **A job succeeds** for transfer 2 → notify with the size transferred.
- When nobody is home, start the backup of the documents.

## Troubleshooting

- **"rclone does not answer"**: check the address and the port from the Gladys
  machine, and that rclone listens to the network (`--rc-addr=0.0.0.0:5572`,
  not `localhost:5572`).
- **"username or password refused by rclone"**: type the `--rc-user` and
  `--rc-pass` again.
- **"start rclone with --rc-user and --rc-pass (or --rc-no-auth)"**: rclone runs
  without authentication; add them to its command.
- **A job fails with "didn't find section in config file"**: the remote of the
  source or of the destination does not exist in the configuration of rclone.
- **A remote is missing in Discover**: its storage does not tell its space
  (S3, B2…), or could not be read: see the logs.
- **A job started elsewhere was not announced**: it ended between two reads;
  choose a shorter refresh interval.
- To see more, set the `LOG_LEVEL` variable of the integration to `debug`.

## Limits

- One rclone per integration, three transfers.
- The integration does not configure rclone nor its remotes, and does not stop
  a job.
- An old rclone that does not list its running jobs (`runningIds` of
  `job/list`) only lets the integration follow the transfers it starts.
- rclone keeps its jobs and its totals in memory: they start again from zero
  when it restarts, and a job interrupted then is announced as failed.
- Not affiliated with rclone. Report a problem or an idea on
  [the issues](https://github.com/guim31/gladys-rclone/issues).
