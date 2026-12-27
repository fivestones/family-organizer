# Running the PowerSync slice on staging

**Date:** 2026-10-13
**For:** [Scope 7.2](../roadmap.md#72-one-slice-end-to-end) of the roadmap. The plan is [powersync-migration.md](powersync-migration.md).

This puts a second copy of the app beside the live one, running on Postgres and PowerSync with a copy of the family's data, so that the part of the app that has been built on PowerSync can be used on real devices. The live app is not touched: it keeps its own containers, its own environment file and InstantDB.

What you get at the end is one address. Every page on it leads to `/sync`: a day's chores, checked off and unchecked, and the currency and countdown settings, with sign-in, a sync badge and a list of changes that did not go through.

**What has been tried.** The native iPhone app activated on staging and received the family, settings and units. After the [25 December 2026 upgrade](powersync-migration.md#implementation-log), clients using HTTP streaming and WebSockets both received the chore schedules through the staging proxy. The iPhone and iPad browser checks below remain open.

**If the phone says Synced but shows no chores**, check the staging revision, applied migrations and deployed sync configuration together. The native chore day needs the schedules and assignments in `chore_versions` from migration 0021. An older stream can finish successfully without sending any of those rows. After upgrading the server and sync rules, reopen the app with its existing database so pending changes are preserved.

## What you need

- A hostname for staging, served over HTTPS by a reverse proxy on the same machine. It has to be its own hostname: a browser keeps storage, the service worker and the activation cookie per address, and staging must not share them with the live app.
- A folder of its own with a checkout of this repository. Staging shares nothing with the live app, which may be on this machine or another: its own folder and `.env`, its own image, its own Postgres, its own Docker network. It imports from Apple calendars by itself once an Apple account is connected in its Settings. Its files are kept by VersityGW, in an ordinary folder of the staging checkout.
- The export of the live data, under `.migration/exports/` on the machine it was made on. It holds the family's data in plain text. Copy it to the staging folder by hand and do not commit it.

## Steps

All commands are run in the staging folder.

**1. Make its `.env`.** The script prints fresh secrets, the three ports staging is reached on, the file storage's settings, and the two lines that make every `docker compose` command in this folder a staging command. It needs only Node, so a stock image runs it before the app's own image exists.

```bash
docker run --rm -v "$PWD:/app:ro" -w /app node:24-alpine node scripts/powersync/setup-env.mjs --staging > .env
```

Change `STAGING_APP_PORT`, `STAGING_POWERSYNC_PORT` and `STAGING_STORAGE_PORT` in it if 8440, 8430 and 8450 are taken. Put the staging address in `NEXT_PUBLIC_S3_ENDPOINT`, as `https://<staging hostname>`. To own the files yourself rather than root, set `STORAGE_USER` to your `$(id -u):$(id -g)` and make the two folders first: `mkdir storage storage-metadata`. `.env` is ignored by git.

**2. Build and start it.**

```bash
docker compose up -d --build
```

Five containers start: the app as `family-organizer-staging`, the worker that asks it to look at the Apple calendars, Postgres, the PowerSync service and the file storage. The app is on `127.0.0.1:8440`, the sync service on `127.0.0.1:8430` and the file storage on `127.0.0.1:8450`, reachable from this machine only. Files are kept under `storage/<S3_BUCKET_NAME>/`, each a plain file, with what S3 knows about each, such as its type, under `storage-metadata/`. The app creates its tables as it starts. The PowerSync service logs once that its publication is missing and carries on by itself when the tables exist.

**3. Point the reverse proxy at it.** Three rules on the staging hostname: `/powersync/` to the sync service with the prefix removed and response buffering off, `/media/` (the bucket's name) to the file storage with the path unchanged, and everything else to the app. In Caddy, inside the site that serves the hostname:

```caddy
@family-organizer-staging host <staging hostname>
handle @family-organizer-staging {
    handle_path /powersync/* {
        reverse_proxy 127.0.0.1:8430 {
            flush_interval -1
        }
    }
    # Files, with the path left as it is: a signed link covers it
    handle /media /media/* {
        # A file is only ever itself: no browser guesses at its type, and no script in it runs as the app's own
        header X-Content-Type-Options nosniff
        header Content-Security-Policy "script-src 'none'"
        reverse_proxy 127.0.0.1:8450
    }
    handle {
        reverse_proxy 127.0.0.1:8440
    }
}
```

The name after `@` on the first line must be the name `handle` is given on the second. A signed link to a file covers the hostname and the path, so the file storage's rule is `handle`, which keeps the path, not `handle_path`, and Caddy passes the Host header on unchanged by itself. Files come from the app's own address, so no cross-origin settings are needed. Caddy passes WebSocket upgrades by itself. In nginx the sync service's rule is a `location /powersync/` with `proxy_pass http://127.0.0.1:8430/;`, the `Upgrade` and `Connection` headers passed, `proxy_buffering off` and a long `proxy_read_timeout`; that one has not been run.

**4. Load the family's data.** With the export copied to `.migration/exports/` in the staging folder:

```bash
docker compose run --rm --user "$(id -u):$(id -g)" -v "$PWD/.migration:/app/.migration" family-organizer node scripts/migrate/import.mjs
```

It runs as you, so the export can stay readable by nobody else. It prints how many rows went into each table, anything it held back, and every conversion that changed how a value is held, and writes a report with the held-back rows under `.migration/imports/`.

For a new household with nothing to import, skip this step. After step 5, create the first parent with a one-time setup code as [powersync-first-parent.md](powersync-first-parent.md) describes.

**5. Tell staging's clients to use PowerSync.**

```bash
docker compose exec family-organizer node scripts/powersync/installation.mjs backend powersync
```

**6. Open it.** On a device, go to `https://<staging hostname>/?activate=<DEVICE_ACCESS_KEY from the staging .env>`. It should open Home with the badge at the top saying "Synced". Pick yourself from the button at the top right to log in.

## What to try

These are the checks only a real device can make ([Phase 2](powersync-migration.md#phase-2--one-slice-end-to-end)):

- On an iPad and an iPhone, in Safari, as a home-screen app, and in Orion: does it load and show "Synced"?
- Check off a chore on one device. Does it appear on another, and how quickly?
- Turn on airplane mode, check off a chore, turn it off. Does the badge go from "Offline" back to "Synced"? Holding the pointer over it says how many changes are waiting.
- **Close the browser completely, turn on airplane mode, and open the app.** Does it start, show who was signed in and the day's chores, and take a checkoff? It does in Chromium and Firefox. On Safari nothing here could settle it: Playwright's WebKit cannot load any page offline, which says nothing about Safari either way.
- Log in as a parent over a kid, with "Remember me on this device" off, and log out again. Does it go back to the kid?
- Compare a few days' chores with the live app.

## The nightly jobs

Once by hand, to see the backup work:

```bash
sh scripts/powersync/nightly.sh
```

It copies the uploaded files to `files` under `BACKUP_DIR` (`./backups` unless set), writes a dump of the database beside them and compacts the sync service's storage. Getting the backups off the machine is its job only if `BACKUP_OFFSITE_REMOTE` names an rclone remote; set it to `external` if your own backup takes that folder. `https://<staging hostname>/api/health` then shows, under `data`, the sync service connected, how old the backup is, and anything that wants attention.

## Taking it down

```bash
docker compose down --volumes
```

`--volumes` removes staging's Postgres data, which is only ever a copy. The files stay in `storage/` and `storage-metadata/` until those folders are deleted.

To run it every night, use the machine's scheduler: the line for cron is at the top of the script. With systemd, a user's own timer does it without root, and catches up after a night the machine was off (`loginctl enable-linger` lets it run with nobody logged in):

```ini
# ~/.config/systemd/user/family-organizer-backup.service
[Unit]
Description=Back up Family Organizer

[Service]
Type=oneshot
ExecStart=/bin/sh %h/<the folder>/scripts/powersync/nightly.sh

# ~/.config/systemd/user/family-organizer-backup.timer
[Unit]
Description=Back up Family Organizer every night

[Timer]
OnCalendar=*-*-* 02:30
Persistent=true

[Install]
WantedBy=timers.target
```
