# Moving your own copy off InstantDB

**For:** anyone running their own copy of this app from before December 28, 2026.

Instant Cloud stops on **August 31, 2027**. This app now runs on Postgres, with PowerSync keeping each device in step ([why and how](powersync-migration.md)), and the version on InstantDB is no longer in the repository. Your data moves by an export and an import that you run yourself, on your own machine. Nobody else looks at your data.

**Do not update your copy with `docker compose up --build` before you have read this.** The new version starts with an empty database. Your old data stays in InstantDB either way, and nothing here changes or deletes it.

## What the import decides for you, and how

It was written so that it cannot lose something without saying so.

- **Everything in your export is accounted for.** Every entity and every attribute is carried into a column, or left behind on purpose and named, with the reason, in the import's output. The list of what is left behind, and why, is at the top of `scripts/migrate/mapping.mjs`.
- **Something it has never heard of stops it.** If your copy of the app added an entity or an attribute, the import names it and loads nothing. You then map it, list it as left behind, or run again with `--leave-unknown-behind` to say you mean to lose it.
- **A row the new database cannot hold is held back, never dropped.** The new schema says things Instant did not: a completion belongs to a chore, an update to a task, a person is in a thread once. A row that breaks one of those, nearly always something left over from a thing since deleted, is written to a file beside the import's report with the reason, and counted in the output. You can read it, and if you want it kept, mend it in Instant and export again.
- **Where two records disagree, a rule decides and the output says how often.** One default envelope for each person, the first as the app reads them. One tag of a name. The newest of two answers to the same question. Each is a line under "Conversions", with a count.
- **A check that shares no code with the import then compares the two.** It works out what should be in Postgres from your export's raw files and compares field by field, money included: every envelope's ledger must add up to the same total before and after, with no rounding. It exits with an error if anything differs.

## 1. Try it on your data

This changes nothing anywhere, and your app keeps running. All commands are run in the folder of your checkout, which has the `.env` your app already uses, with `INSTANT_APP_ID` and `INSTANT_APP_ADMIN_TOKEN`.

Get the new version of the code. Your running containers don't change until you rebuild them.

```bash
git pull
```

Install what the scripts need, inside a container, so that Docker is all you need. It takes a few minutes and is needed once.

```bash
docker run --rm -v "$PWD:/app" -w /app node:24 npm ci
```

Read everything out of your Instant app into `.migration/exports/`. The script is built so that it cannot reach a write.

```bash
docker run --rm -v "$PWD:/app" -w /app node:24 node scripts/migrate/export.mjs
```

Load that export into a Postgres that lives only inside the command, run the check, and throw the database away.

```bash
docker run --rm -v "$PWD:/app" -w /app node:24 node scripts/migrate/rehearse.mjs
```

It prints how many rows go into each table, what would be held back and why, what was converted, and the result of every check. It ends with one of:

- `This export will import, whole.`
- `This export will import. N rows will be held back…`
- a list of what it does not know, or of the checks that failed. Either is worth an issue on this repository. The output holds counts, names of attributes and ids, and never a value you stored.

`.migration/` holds your family's data in plain text. Git ignores it. Do not commit it, and do not paste its files anywhere.

## 2. The move itself

Allow an hour. Do not start until the rehearsal above ends well.

**Let every device finish.** Open the old app on each one that has been offline, and wait until it says it is synced. What a device has not sent when you stop the app is not in the export.

**Stop the old app**, and take a last export and rehearse it, with the two commands above.

```bash
docker compose stop family-organizer family-organizer-calendar-sync-worker
```

**Make the new `.env`.** Keep the old one: you need values from it, and it is the way back.

```bash
mv .env .env.instantdb
docker run --rm -v "$PWD:/app:ro" -w /app node:24 node scripts/powersync/setup-env.mjs > .env
```

In the new one, put your app's address in `NEXT_PUBLIC_S3_ENDPOINT`. Then copy these over from the old one, in place of the new values, if you had them:

- `DEVICE_ACCESS_KEY`, so that links you have shared still work
- `CALDAV_CREDENTIAL_ENCRYPTION_KEY` and `CALDAV_CREDENTIAL_ENCRYPTION_KEY_VERSION`, or you will have to enter the Apple password again
- `DOCKER_NETWORK_NAME`, `DEVICE_AUTH_COOKIE_DOMAIN` and `OPEN_EXCHANGE_RATES_APP_ID`

**Point your reverse proxy at two more things** on the app's address: the sync service under `/powersync/`, and the uploaded files under `/media/`. [`family-organizer.subdomain.conf`](../family-organizer.subdomain.conf) is the whole file for nginx, and [the staging guide](powersync-staging.md) has the rules for Caddy.

**Start the new app.** It makes its tables as it starts.

```bash
docker compose up -d --build
```

**Load your data, and check it.** The network's name begins with the name of your checkout's folder; `docker network ls` shows it.

```bash
docker run --rm --network family-organizer_data -v "$PWD:/app" -w /app -e "$(grep '^DATABASE_URL=' .env)" node:24 node scripts/migrate/import.mjs
```

```bash
docker run --rm --network family-organizer_data -v "$PWD:/app" -w /app -e "$(grep '^DATABASE_URL=' .env)" node:24 node scripts/migrate/verify.mjs
```

It must end with `Every check passed.` If it doesn't, the import can be done again with `--replace`, which empties the tables first.

**Copy the uploaded files.** They are in your old MinIO container, which is still running because nothing has stopped it. This copies them into the new storage. Fill in the network your containers share, and the old and new bucket names and keys, from the two `.env` files.

```bash
docker run --rm --network docker_default \
  -e RCLONE_CONFIG_OLD_TYPE=s3 -e RCLONE_CONFIG_OLD_PROVIDER=Minio -e RCLONE_CONFIG_OLD_ENDPOINT=http://minio:9000 \
  -e RCLONE_CONFIG_OLD_ACCESS_KEY_ID=OLD_KEY -e RCLONE_CONFIG_OLD_SECRET_ACCESS_KEY=OLD_SECRET \
  -e RCLONE_CONFIG_NEW_TYPE=s3 -e RCLONE_CONFIG_NEW_PROVIDER=Other -e RCLONE_CONFIG_NEW_ENDPOINT=http://family-organizer-storage:7070 \
  -e RCLONE_CONFIG_NEW_ACCESS_KEY_ID=NEW_KEY -e RCLONE_CONFIG_NEW_SECRET_ACCESS_KEY=NEW_SECRET \
  rclone/rclone:1.73.1 copy old:OLD_BUCKET new:media --s3-no-check-bucket
```

The same command with `check` in place of `copy` compares them, and should report 0 differences.

**Open the app** on one device and look around: a day's chores, someone's money, a photo, the messages. Browsers that were let in before still are. Then set up [the nightly backup](../README.md#docker--self-hosting), because Instant Cloud will no longer be keeping one for you.

**The phone app has to be built again** from the new version of the code ([mobile/README.md](../mobile/README.md)). The old one goes on writing to InstantDB, where nobody will see it, so remove it from every phone.

## Going back

Until you enter something in the new app, going back costs nothing: check out the tag `last-instantdb`, put `.env.instantdb` back as `.env`, and run `docker compose up -d --build`. Afterwards, whatever was entered in the new app stays there.

Keep the old MinIO container and its volume, and your Instant app, until you are sure. For an official copy of the Instant data, run `npx instant-cli@latest backup download --latest` before the service ends.
