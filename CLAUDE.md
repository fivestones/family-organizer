# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## InstantDB is gone

Until December 28, 2026 the app ran on InstantDB. It runs on **PowerSync and Postgres only**, and the InstantDB version is deleted. The tag `last-instantdb` marks the last commit that had both. Build nothing on InstantDB, and bring nothing of it back.

- **What is left** is `scripts/migrate/`, which takes a family's data out of InstantDB and into Postgres, for people whose copy of this app still has to move ([guide](docs/upgrade-from-instantdb.md)). It only reads from InstantDB. Keep it working.
- **David's `.env` on his Mac is from before the move.** It has the keys to the old InstantDB app and the old file storage, which both still hold the family's real data, and no database. Point nothing at them. `npm run dev:stack` and the tests bring settings of their own.
- **The live app is fam.dat.im, and st.dat.im is for trying new versions.** Both databases hold the family's real data. Back up before a change to either, and never import over one.
- **Older documents in `docs/`** describe the InstantDB version and name files that are gone. Each says so at its top.

## Rules
- Do your very best to write code that is both perfectly functional and exetremely good looking.
- When you finish coding something, do not test the UI unless you have been explicitly instructed to do so. I will do the UI testing for you. That means you must skip preview verification (unless I ask you to do so for a specific case).
- After any update, bug fix, or new feature, commit it. Don't leave finished work uncommitted: once a change is complete and its checks pass, make a focused commit with a message that says what changed and why, before moving on to the next piece of work.
- **Connection comes first.** David's founding principle for how the app works: it is there to help a family talk, work together and be part of each other's lives, and that matters more than keeping things private between them. Make sharing the easy thing. Don't add a restriction, a warning, a special default or an extra step to guard one family member from another, parent or child, unless David asks for it. It doesn't mean everyone sees everything: a message goes only to the people it was sent to.
- Write American English everywhere: the app's text, code, comments, docs and commit messages. A chore is "checked off" or "marked done", never "ticked". Say "rotation" (not "rota"), "every two weeks" (not "fortnightly"), "vacuum" (not "hoover"), and write dates as "Monday, March 1". Some older docs and comments, and the walkthroughs of British and Australian families, use British wording. Don't copy it.

## Commands

```bash
# Development
npm run dev:stack        # The app with Turbopack, on an empty throwaway database, sync service and file storage (needs Docker). Prints a link that opens it
npm run dev              # The same without the services, for a database that DATABASE_URL names

# Mobile (Expo)
npm run mobile:start     # Start Expo dev server
npm run mobile:ios       # Run on iOS simulator

# Checks (GitHub runs these, the unit tests and a production build on every push to main: .github/workflows/)
npm run lint             # the phone's code by its own rules, then everything else
npm run typecheck        # tsc for the web app, then for mobile/

# Testing
npm test                 # Run all Vitest tests
npm run test:watch       # Vitest watch mode
npm run test:coverage    # Vitest with coverage report

# Run a single test file
npx vitest run test/unit/packages/data-finance-currencies.node.test.ts

# The app against a real sync service (needs Docker; each starts a throwaway Postgres + PowerSync and stops it)
npm run test:sync:live   # real devices through the real sync service, no browser
npm run test:sync:e2e    # builds the app, then Playwright in Chromium, Firefox and WebKit, side by side, each on its own stack
node scripts/powersync/e2e-browsers.mjs chore-day.spec.ts   # some specs, on the build there is
```

## Architecture

This is a **Next.js 16 + Expo** family management app on **Postgres and PowerSync** ([docs/powersync-migration.md](docs/powersync-migration.md); its log is the record). Postgres is the database, each device keeps a local SQLite copy of what its person may see, and PowerSync syncs between them. A screen reads and writes the local copy, so it works offline. The server judges every write as it arrives. Money, sending a message and PINs go through server routes and need a connection.

### Key architectural layers

**Screens.** On the web, `app/` and `components/sync/`. On the phone, `mobile/app/(family)/` and `mobile/src/powersync/`. Both have the same addresses, such as `/chores`. `test/dom/mobile/` draws the phone's over a real local database.

**Data layer** (`packages/data`, imported on the web from `@/lib/data` and on the phone from `mobile/src/lib/data.js`): typed reads and mutations, such as `useSetting('countdown')` and `saveSetting(...)`. A screen holds no queries. Read `packages/data/README.md` before adding to it.
- `packages/data/src/powersync/` is the layer over a person's local database.
- `packages/data/src/policy/` is the write rules, shared by device and server.
- `packages/data/src/session/manager.ts` decides whose database is whose.

**Server** (`lib/server/`): its Postgres connection, sessions, the upload route's logic, money, messages, calendar sync and the sync token. Used by routes under `app/api/`.

**Schema** (`db/migrations/*.sql`): applied by the server as it starts. `db/types.ts` types it for Kysely, and a contract test holds the two together. `powersync/` is the sync service's configuration.

**Adding a synced table** means a migration (which also adds it to the publication), its columns in `powersync/sync-config.yaml` (in a stream whose `priority` says how soon a page needs it, which `arrivalOf` in the device's schema repeats), its table in `packages/data/src/powersync/schema.ts`, its entry in the policy, and its part of `scripts/migrate/mapping.mjs`. Contract tests fail if these disagree. A table only the server reads gets the migration, without the publication, and its part of the mapping. A stream finds a person's rows by something they have few of, such as a conversation, never by message: past 1,000 lookups the sync service sends that person nothing at all.

**Moving the family's data.** `node scripts/migrate/rehearse.mjs` imports the newest export under `.migration/exports/` into an in-process Postgres and verifies it, printing counts only. Run it after changing a migration, the mapping or the verification. The export is the family's real data: never commit it, and never write a stored value — a name, a chore's title, a message — into a file, a test or a commit message. `node scripts/migrate/leak-check.mjs` searches what is staged for the export's names and phrases and prints where, never what; `node scripts/migrate/leak-check.mjs origin/main..` does the same for every commit not yet pushed. Run it before committing in any session that has read the export, and before any push.

### Auth / device access model

Two-layer auth:
1. **Device auth** (`lib/device-auth.ts`, `lib/device-auth-server.ts`): `proxy.ts` gates the entire app — unauthenticated devices are redirected to `/activate`. The `/api/device-activate` endpoint validates `DEVICE_ACCESS_KEY` and sets a cookie. Each browser and phone has a token of its own (`lib/server/devices.ts`), so a parent can see and remove one in Settings. Always ask with `getDeviceAuthContextFromNextRequest` or `recognizeBrowser`, never by reading a cookie.
2. **People** (`lib/server/sessions.ts`, `lib/server/sign-in.ts`): a person logs in with their PIN, if they have one, at `/api/auth/sessions`, and gets a session as a `kid` or a `parent`. Changing someone's role or PIN ends their sessions elsewhere. Wrong PINs are counted per person, before the PIN is looked at (`lib/pin-tries.ts`). With nobody logged in, someone can be picked to check off chores. `components/sync/ParentOnly.tsx` guards parent-only pages, `components/sync/auth/LoginModal.tsx` takes the PIN, and `components/sync/session.tsx` tells a screen who is there. On the phone these are `Guard.js`, `Household.js` and `session.js` in `mobile/src/powersync/`.

**What the server tells every device** ([the cutover protocol](docs/powersync-migration.md#the-cutover-protocol)): the `installation` row says whether changes are paused, the oldest build allowed and the data generation. `node scripts/powersync/installation.mjs` shows and sets it. Devices check in at `POST /api/devices/check-in` as they open, on return to the front and every minute (`packages/data/src/session/watch.ts`; drawn by `components/devices/AppNotice.tsx` and `mobile/src/components/AppNotice.js`). While changes are paused `proxy.ts` refuses every non-GET API request: a new route that changes nothing but uses POST goes on the list in `isServedWhileFrozen` (`lib/device-auth.ts`), and a server action that changes something starts with `requireActionChange`. Raise `CLIENT_BUILD` in `packages/data/src/session/check-in.ts` when the server must be able to require a new build.

### Web app pages and features

**Routes.** Each page's file is under `app/`:
- First, you have to activate the app. If you try to load any route before doing this, you will get a 404 not found error. `npm run dev:stack` prints the link that does it, `http://<ip>:<port>/?activate=<DEVICE_ACCESS_KEY>`; on a deployment the key is in its .env file. This will activate you and immediately redirect you to `/`. Then you will be able to get to any of the other routes without a 404 error.
- `/activate` — Device activation screen (enter shared `DEVICE_ACCESS_KEY`). You should not use this to activate; it's for human use and you can use the method described above for quicker access.
- `/` — The dashboard: the family's or one person's, arranged from widgets.
- `/chores` — The day's chores (`ChoresTracker` + `ChoreList`). Family member sidebar, date carousel, add/edit/delete chores, task series checklists with file attachment previews, checking off.
- `/countdown` — The countdown runner. Start, and a step gets a timer for its own duration; finish it and the next begins. Shows one or several family members' runs, with ahead/behind and a deadline forecast.
- `/routines` — Routine manager (parent-only). A routine is a named, ordered group of chores, built from existing chores or from typed steps whose chores are created on save.
- `/calendar` — Multi-week calendar with drag-and-drop events. Supports both Gregorian and Nepali (Bikram Samvat) views. Displays chore dates and calendar items.
- `/task-series` — Task series manager (parent-only). Lists all series with status filters (draft/pending/in_progress/archived), batch delete, progress tracking.
- `/messages` — The family's conversations. A message can be about something in the app (a pointer), which opens beside the conversation.
- `/task-series/new` and `/task-series/[seriesId]` — For whoever isn't a parent, the second is the series to read, with every task. For a parent, a TipTap-based rich text editor for creating/editing task series. Supports slash commands, nested task indentation, drag-and-drop reordering, and day-break markers.
- `/familyMemberDetail` — Per-member allowance management: multiple currency envelopes, deposits/withdrawals/transfers between envelopes or to other members, transaction history, savings goals, recurring allowance schedule setup.
- `/allowance-distribution` — Parent-only allowance distribution workflow. Selects a period, calculates weight-based completion percentage, handles fixed up-for-grabs rewards, previews and executes payouts.
- `/files` — File manager. Upload images (resized server-side to 64/320/1200px via Sharp) and documents, grid gallery view, preview modal.
- `/settings` — Parent-only currency settings (toggle enabled currencies; at least one required).


**Key components to know** (in `components/sync/` unless a path says otherwise):
- `chores/ChoresTracker.tsx` / `chores/ChoreList.tsx` — the core chore UI; chore display, completion toggling, and the `DetailedChoreForm.tsx` dialog for creating/editing chores (rrule picker, rotation, weight, up-for-grabs, reward type/currency, date preview).
- `components/MainNav.tsx` — the header navigation. `NAV_ENTRIES` is the single list of pages: a new route gets its link by being added there, as a page of its own or inside a group.
- `family/FamilyMembersList.tsx` — member management with photo upload (crop), drag-and-drop reorder (Atlaskit PDND), role and PIN configuration.
- `tasks/TaskSeriesChecklist.tsx` — renders the rolling-queue task list inside a chore row, including nested sub-tasks, file/note previews, and a completion fireworks animation.
- `money/MemberAllowanceDetail.tsx` — the full envelope finance UI for one member.
- `countdown/` — `useCountdownRunner.ts` reads the day and owns every write to a run; `RunnerPanel.tsx` draws one person's countdown; `FocusedCountdownPage.tsx` is the page shell. `chores/SequenceTimeline.tsx` is the separate parent-facing plan view at `/chores/all`.
- `things/` — anything in the app that a message can be about ([docs/discuss-anything.md](docs/discuss-anything.md)): `ThingPanel.tsx` is a thing with everything said about it, beside a conversation or over a page, `DiscussThis.tsx` the button for it, `Arrival.tsx` scrolls to a thing and flashes it, and `WayBack.tsx` leads back. The phone's are in `mobile/src/powersync/things/`, and its page for a thing is `/about`.
- `routines/` — `RoutineManager.tsx` and `RoutineEditor.tsx` for `/routines`; `chores/RoutineDayRows.tsx` is the collapsed routine row in the day list.

**Server API routes:**
- `POST /api/device-activate` — sets device auth cookie
- `/api/devices` — the household's devices for a parent (list, name, remove, end shared access), and `POST /api/devices/check-in` for each device's own report
- `/api/auth/*` — log in and out, PINs, and ending someone's sessions
- `/api/sync/*` — the sync token, the upload route every device's changes go through, and setting up the first parent
- `POST /api/finance/mutations` — performs authenticated ledger mutations with fresh server reads and invariant checks
- `/api/messages/*` — bootstraps threads and performs message, reaction, acknowledgement, read-state, watch, and preference mutations
- `/api/calendar-sync/apple/*` — parent/cron-authenticated Apple Calendar connection and sync operations
- `POST /api/avatar-variants` — authenticated multipart fallback for already-resized avatar variants
- `/api/mobile/*` — bearer-authenticated mobile device, principal, file, and iOS Shortcut endpoints

### Core business logic

All of it is in `packages/data/src/`, and the web, the phone and the server run the same code.

- **When a chore is due** (`chores/occurrences.ts`): `rrule` recurrence, less paused, ended and called-off days, worked out from the version of the chore in force that day (`chores/versions.ts`). An edit applies from a date and leaves earlier days as they were.
- **Whose turn it is** (`chores/turns.ts`): rotations, and who stands in during time off. `chores/schedule.ts` answers who a chore falls to on a day.
- **Checking off** (`chores/mutations.ts`, `chores/marking.ts`): `completeChore`, `reopenChore` and marking a chore not done. A completion's id is made from the chore, the person and the day, so two devices converge.
- **The family's day** (`chores/family-day.ts`): a day is a `YYYY-MM-DD` key, and today is the family's own, in its time zone and past its day boundary.
- **Countdown** (`chores/countdown.ts`, `chores/runner.ts`, `chores/runs.ts`): two clocks. The planner packs chores as late as their deadlines allow and is only the yardstick; the runner drives the ring from `stepStartedAt + durationSecs` and honors each timing mode's earliest-allowed gate. Specified in `docs/countdown-redesign.md`.
- **Routines** (`chores/routines.ts`, `chores/routine-writes.ts`): a routine's steps are chores in an order. A chore is folded into its routine's day-list row when it has a routine step *and* is hidden from the day list.
- **Task series** (`tasks/`): a rolling queue. Tasks advance as they are completed, not by the calendar; day breaks divide them into sittings.
- **Allowance** (`chores/allowance.ts`, `chores/payday.ts`, `chores/settlement.ts`): the weighted percentage of a period, fixed rewards for up-for-grabs chores, and settling and correcting a period. The device shows what a payment would be and the server checks it with the same code.
- **What a message is about** (`things/`): an address such as `task:<id>`, with the name the thing had then and what it was in. `things/address.ts` and `things/ways-up.ts` are the only places that know the kinds and what each is in. A new kind starts there. `things/filter.ts` narrows a conversation to one thing, and counts each step up from it.
- **Money** (`finance/`): changed only by asking the server (`requestFinance`, `lib/server/finance.ts`).
- **Time machine** (`lib/time-machine.ts`): Dev/test utility that patches `Date` via a `localStorage` offset (`debug_time_offset`). Used extensively in tests; `packages/shared-core/src/time-provider.ts` exposes `getNow()` which tests can override.

### File storage

S3-compatible object storage: VersityGW, in `docker-compose.yml`. Authenticated server actions in `app/actions.ts` issue constrained presigned uploads, finalize attachment metadata, list/delete objects for parents, and sweep orphaned task uploads. The browser creates 64/320/1200px PNG avatar variants and uploads them with parent-authorized presigned posts; `POST /api/avatar-variants` is the authenticated multipart fallback. Configured via `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME` env vars.

### Monorepo workspace packages

- **`packages/shared-core`** (`@family-organizer/shared-core`): Pure TS utilities shared between web and mobile. Contains `chores.ts`, `date.ts`, `time-provider.ts`.
- **`packages/mobile-contracts`**: API contract types between the Next.js backend and the Expo mobile client.

### Mobile app (`mobile/`)

Expo/React Native app using Expo Router. Its reads and writes go through the data layer, over a local database opened by `mobile/src/powersync/platform.ts`. Next.js routes serve device activation, sessions, files, iOS Shortcuts, messages and money. Base URL configured via `EXPO_PUBLIC_API_BASE_URL` (defaults to `http://localhost:3000`). API client lives in `mobile/src/lib/api-client.js`.

- `mobile/app/_layout.js` gives a device the family's pages, or the activation page until it is let in. `DeviceSessionProvider` keeps the device's token.
- `mobile/src/powersync/PowerSyncHome.js` is the frame: it starts the session manager, checks in with the server, and mounts everything afresh when the person changes.
- [Roadmap 7.7](roadmap.md#77-the-app-built-new-on-powersync) has what is left to try on a real phone.

## Test conventions

Test files live under `test/` and `e2e-sync/`:

- `*.node.test.ts` — Node environment (default vitest env)
- `*.dom.test.ts` — Browser environment; add `// @vitest-environment jsdom` at top of file
- `test/unit/` — Pure logic; `test/integration/` — route handlers and the gate, `proxy.ts`; `test/contracts/` — schema/permission regression guards; `test/dom/` — React component behavior
- `e2e-sync/` — Playwright browser flows, against a real sync service

Time-sensitive tests (recurrence, allowance periods, parent idle expiry) should use `test/utils/fake-clock.ts` rather than raw `vi.useFakeTimers()`.

Mock Radix UI primitives when testing form logic rather than UI internals.

## Environment variables

| Variable | Purpose |
|---|---|
| `DEVICE_ACCESS_KEY` | Shared secret for device activation |
| `DEVICE_AUTH_COOKIE_DOMAIN` | Optional parent domain for activation-cookie SSO across sibling subdomains |
| `NEXT_PUBLIC_ENABLE_TIME_MACHINE` | Explicitly enable the debug Date patch in production (normally unset) |
| `S3_ENDPOINT` / `NEXT_PUBLIC_S3_ENDPOINT` | Where the server and where devices reach the file storage. The second is built into the app |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` / `S3_BUCKET_NAME` | S3 credentials |
| `DATABASE_URL` | Postgres. The server stops as it starts without it |
| `POWERSYNC_JWT_PRIVATE_KEY` / `POWERSYNC_JWT_KID` / `POWERSYNC_JWK_N` / `POWERSYNC_JWK_E` | The key the app signs sync tokens with, and its public half for the sync service. `node scripts/powersync/setup-env.mjs` prints all of these |
| `POSTGRES_PASSWORD` / `POWERSYNC_DB_PASSWORD` | For the Postgres and PowerSync services in `docker-compose.yml` |
| `NEPALI_CALENDAR_CHECK` | `off` stops the server from reading published Nepali calendars and correcting its own by them |
| `BACKUP_DIR` / `BACKUP_KEEP_DAYS` / `BACKUP_OFFSITE_REMOTE` / `RCLONE_CONFIG_DIR` | For `scripts/powersync/nightly.sh`: where database dumps go, how long they stay, and the rclone remote they are copied to |
| `INSTANT_APP_ID` / `INSTANT_APP_ADMIN_TOKEN` | Only for `scripts/migrate/export.mjs`, which takes a family's data out of InstantDB |
