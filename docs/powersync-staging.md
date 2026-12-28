# A second copy for trying new versions

This puts a second copy of the app beside the one the family uses, with a copy of the family's data, so that a new version can be used on real devices before the family gets it. The two share nothing. David's is st.dat.im, beside fam.dat.im. [The README](../README.md#docker--self-hosting) has the steps for a first copy.

## What you need

- A hostname for staging, served over HTTPS by a reverse proxy on the same machine. It has to be its own hostname: a browser keeps storage, the service worker and the activation cookie per address, and staging must not share them with the live app.
- A folder of its own with a checkout of this repository. Staging shares nothing with the live app, which may be on this machine or another: its own folder and `.env`, its own image, its own Postgres, its own Docker network. It imports from Apple calendars by itself once an Apple account is connected in its Settings. Its files are kept by VersityGW, in an ordinary folder of the staging checkout.
- A nightly backup of the live copy, if staging is to have the family's data.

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

**4. Load a copy of the family's data.** Copy the newest dump and the `files` folder from the live copy's `backups` into the staging folder's `backups`, and stop what reads the database:

```bash
docker compose stop family-organizer family-organizer-calendar-sync-worker fo-powersync
```

Empty staging's database and load the dump into it. The compose services know which database is staging's own, so this cannot reach the live one:

```bash
docker compose exec -T fo-postgres dropdb -U family_organizer --force family_organizer
docker compose exec -T fo-postgres createdb -U family_organizer family_organizer
docker compose exec -T fo-postgres pg_restore -U family_organizer -d family_organizer --no-owner < backups/<the dump>
```

Give staging an identity of its own, so that a device never takes one copy's data for the other's, and turn off the import from Apple calendars, so that only one copy asks Apple:

```bash
docker compose exec -T fo-postgres psql -U family_organizer -d family_organizer -c "UPDATE installation SET id = gen_random_uuid()" -c "UPDATE calendar_sync_accounts SET status = 'disabled'"
```

Copy what is in `backups/files/` into `storage/<S3_BUCKET_NAME>/`, then start everything again with `docker compose up -d`.

For a household with nothing to load, skip this step, and create the first parent with a one-time setup code as [powersync-first-parent.md](powersync-first-parent.md) describes.

**5. Open it.** On a device, go to `https://<staging hostname>/?activate=<DEVICE_ACCESS_KEY from the staging .env>`. It should open Home with the badge at the top saying "Synced". Pick yourself from the button at the top right to log in.

**If a phone says Synced but shows no chores**, compare the version of the code, the applied migrations and the sync service's rules. A sync service started before the update can finish without sending what a new table holds. `docker compose restart fo-powersync` has it read its rules again.

## Trying a new version

```bash
sh scripts/powersync/nightly.sh
git pull
docker compose up -d --build
```

The first line is a backup to go back to. A version that changes the database changes it as it starts, and an older version is not made to run on it.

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
