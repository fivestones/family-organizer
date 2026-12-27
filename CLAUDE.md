# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## InstantDB is deprecated. Do not work on it.

David closed InstantDB to all further work on December 27, 2026. The service shuts down on August 31, 2027, and **the app is PowerSync and Postgres only**. The InstantDB code is still in the repository, waiting to be deleted ([roadmap 7.9](roadmap.md#79-cleanup)). Until then it is a trap: it looks current, and it is not.

**Do not fix, extend, test, refactor, audit, document or update packages for anything on InstantDB.** There is no exception for something urgent. When a fault is in both versions, fix the PowerSync one, and say in your report that the old one still has it. When a task seems to need InstantDB work, stop and ask David.

This is the InstantDB version:

- **Old web pages:** the pages under `app/` that are not in `app/sync/`, and the components only they use. `components/ChoreList.tsx` is old; `components/sync/chores/ChoreList.tsx` is the app.
- **Old phone pages:** the ones listed in `mobile/src/powersync/old-routes.js`, except `activate`, with the providers only they use and `mobile/src/features/`, except `countdown/CountdownRing.js`. The app uses those two.
- **Its plumbing:** `instant.schema.ts`, `instant.perms.ts`, `lib/db.ts`, `lib/data-instant.ts`, `lib/instant-admin.ts`, `packages/data/src/instant/`, `components/InstantAppShell.tsx`, `mobile/src/lib/instant-*.js`, and every `instant-auth-*` route.
- **Its half of a file that serves both.** Several routes under `app/api/` ask which backend the deployment is on. Work on the Postgres branch and leave the other as it is.
- **Its tests and scripts:** `e2e/` (the PowerSync ones are in `e2e-sync/`), `npm run test:perms:live`, `scripts/backfill-*` and `scripts/print-*`.

`test/contracts/instant-coupled-files.json` lists every file that reaches InstantDB directly. A contract test fails if a new one does.

What is still allowed:

- **Reading an old screen** to see how the new one should look and behave.
- **Taking the family's data out:** `scripts/migrate/`, which only reads from InstantDB.
- **Keeping it compiling:** the smallest edit that does, when shared code it uses has changed.
- **Deleting it**, when David says so.

**Never write to the InstantDB app.** `.env` points at the family's real data. Do not run `instant-cli push`, `npm run test:e2e`, `npm run test:all` or `npm run test:perms:live`, and do not use the old pages through `npm run dev`. Pushing the schema would delete data.

Older documents in `docs/` were written while the app ran on InstantDB and describe it as current. Where they disagree with this section, this section is right.

## Rules
- Do your very best to write code that is both perfectly functional and exetremely good looking.
- When you finish coding something, do not test the UI unless you have been explicitly instructed to do so. I will do the UI testing for you. That means you must skip preview verification (unless I ask you to do so for a specific case).
- After any update, bug fix, or new feature, commit it. Don't leave finished work uncommitted: once a change is complete and its checks pass, make a focused commit with a message that says what changed and why, before moving on to the next piece of work.
- Write American English everywhere: the app's text, code, comments, docs and commit messages. A chore is "checked off" or "marked done", never "ticked". Say "rotation" (not "rota"), "every two weeks" (not "fortnightly"), "vacuum" (not "hoover"), and write dates as "Monday, March 1". Some older docs and comments, and the walkthroughs of British and Australian families, use British wording. Don't copy it.

## Commands

```bash
# Development
npm run dev              # Start Next.js with Turbopack. With .env as it is, this shows the old InstantDB pages, on the family's real data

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

`test:e2e`, `test:all` and `test:perms:live` are InstantDB's. Do not run them.

## Architecture

This is a **Next.js 16 + Expo** family management app on **Postgres and PowerSync** ([docs/powersync-migration.md](docs/powersync-migration.md); its log is the record). Postgres is the database, each device keeps a local SQLite copy of what its person may see, and PowerSync syncs between them. A screen reads and writes the local copy, so it works offline. The server judges every write as it arrives. Money, sending a message and PINs go through server routes and need a connection.

### Key architectural layers

**Screens.** On the web, `app/sync/` and `components/sync/`, shown at the plain address (`/chores`, not `/sync/chores`) on a deployment with `DATA_BACKEND=powersync`. On the phone, `mobile/app/sync/` and `mobile/src/powersync/`; the pages not built yet say so ([roadmap 7.7](roadmap.md#77-the-app-built-new-on-powersync)). `test/dom/mobile/` draws the phone's over a real local database. A new screen looks and behaves as the old one did.

**Data layer** (`packages/data`, imported on the web from `@/lib/data` and on the phone from `mobile/src/lib/data.js`): typed reads and mutations, such as `useSetting('countdown')` and `saveSetting(...)`. A screen holds no queries. Read `packages/data/README.md` before adding to it.
- `packages/data/src/powersync/` is the layer over a person's local database.
- `packages/data/src/policy/` is the write rules, shared by device and server.
- `packages/data/src/session/manager.ts` decides whose database is whose.

**Server** (`lib/server/`): its Postgres connection, sessions, the upload route's logic, money, messages, calendar sync and the sync token. Used by routes under `app/api/`.

**Schema** (`db/migrations/*.sql`): applied by the server as it starts. `db/types.ts` types it for Kysely, and a contract test holds the two together. `powersync/` is the sync service's configuration.

**Adding a synced table** means a migration (which also adds it to the publication), its columns in `powersync/sync-config.yaml` (in a stream whose `priority` says how soon a page needs it, which `arrivalOf` in the device's schema repeats), its table in `packages/data/src/powersync/schema.ts`, its entry in the policy, and its part of `scripts/migrate/mapping.mjs`. Contract tests fail if these disagree. A table only the server reads gets the migration, without the publication, and its part of the mapping.

**Moving the family's data.** `node scripts/migrate/rehearse.mjs` imports the newest export under `.migration/exports/` into an in-process Postgres and verifies it, printing counts only. Run it after changing a migration, the mapping or the verification. The export is the family's real data: never commit it, and never write a stored value — a name, a chore's title, a message — into a file, a test or a commit message. `node scripts/migrate/leak-check.mjs` searches what is staged for the export's names and phrases and prints where, never what; `node scripts/migrate/leak-check.mjs origin/main..` does the same for every commit not yet pushed. Run it before committing in any session that has read the export, and before any push.

### Auth / device access model

Two-layer auth:
1. **Device auth** (`lib/device-auth.ts`, `lib/device-auth-server.ts`): `proxy.ts` gates the entire app — unauthenticated devices are redirected to `/activate`. The `/api/device-activate` endpoint validates `DEVICE_ACCESS_KEY` and sets a cookie. Each browser and phone has a token of its own (`lib/server/devices.ts`), so a parent can see and remove one in Settings. Always ask with `getDeviceAuthContextFromNextRequest` or `recognizeBrowser`, never by reading a cookie.
2. **People** (`lib/server/sessions.ts`, `lib/server/sign-in.ts`): a person logs in with their PIN, if they have one, at `/api/auth/sessions`, and gets a session as a `kid` or a `parent`. Changing someone's role or PIN ends their sessions elsewhere. Wrong PINs are counted per person, before the PIN is looked at (`lib/pin-tries.ts`). With nobody logged in, someone can be picked to check off chores. `components/sync/ParentOnly.tsx` guards parent-only pages, `components/sync/auth/LoginModal.tsx` takes the PIN, and `components/sync/session.tsx` tells a screen who is there. On the phone these are `Guard.js`, `Household.js` and `session.js` in `mobile/src/powersync/`.

**What the server tells every device** ([the cutover protocol](docs/powersync-migration.md#the-cutover-protocol)): the `installation` row says which backend to use, whether changes are paused, the oldest build allowed and the data generation. `node scripts/powersync/installation.mjs` shows and sets it. Devices check in at `POST /api/devices/check-in` as they open, on return to the front and every minute (`packages/data/src/session/watch.ts`; drawn by `components/devices/AppNotice.tsx` and `mobile/src/components/AppNotice.js`). While changes are paused `proxy.ts` refuses every non-GET API request: a new route that changes nothing but uses POST goes on the list in `isServedWhileFrozen` (`lib/device-auth.ts`), and a server action that changes something starts with `requireActionChange`. Raise `CLIENT_BUILD` in `packages/data/src/session/check-in.ts` when the server must be able to require a new build.

### Web app pages and features

**Routes.** Each page's file is under `app/sync/`:
- First, you have to activate the app. If you try to load any route before doing this, you will get a 404 not found error. After the server is running, get `DEVICE_ACCESS_KEY` from the .env file, and go to `http://<ip>:<port>/?activate=<DEVICE_ACCESS_KEY>`. This will activate you and immediately redirect you to `/`. Then you will be able to get to any of the other routes without a 404 error.
- `/activate` — Device activation screen (enter shared `DEVICE_ACCESS_KEY`). You should not use this to activate; it's for human use and you can use the method described above for quicker access.
- `/` — The dashboard: the family's or one person's, arranged from widgets.
- `/chores` — The day's chores (`ChoresTracker` + `ChoreList`). Family member sidebar, date carousel, add/edit/delete chores, task series checklists with file attachment previews, checking off.
- `/countdown` — The countdown runner. Start, and a step gets a timer for its own duration; finish it and the next begins. Shows one or several family members' runs, with ahead/behind and a deadline forecast.
- `/routines` — Routine manager (parent-only). A routine is a named, ordered group of chores, built from existing chores or from typed steps whose chores are created on save.
- `/calendar` — Multi-week calendar with drag-and-drop events. Supports both Gregorian and Nepali (Bikram Samvat) views. Displays chore dates and calendar items.
- `/task-series` — Task series manager (parent-only). Lists all series with status filters (draft/pending/in_progress/archived), batch delete, progress tracking.
- `/task-series/new` and `/task-series/[seriesId]` — TipTap-based rich text editor for creating/editing task series. Supports slash commands, nested task indentation, drag-and-drop reordering, and day-break markers.
- `/familyMemberDetail` — Per-member allowance management: multiple currency envelopes, deposits/withdrawals/transfers between envelopes or to other members, transaction history, savings goals, recurring allowance schedule setup.
- `/allowance-distribution` — Parent-only allowance distribution workflow. Selects a period, calculates weight-based completion percentage, handles fixed up-for-grabs rewards, previews and executes payouts.
- `/files` — File manager backed by S3/MinIO. Upload images (resized server-side to 64/320/1200px via Sharp) and documents, grid gallery view, preview modal.
- `/settings` — Parent-only currency settings (toggle enabled currencies; at least one required).


**Key components to know** (in `components/sync/` unless a path says otherwise; several have an old namesake outside it):
- `chores/ChoresTracker.tsx` / `chores/ChoreList.tsx` — the core chore UI; chore display, completion toggling, and the `DetailedChoreForm.tsx` dialog for creating/editing chores (rrule picker, rotation, weight, up-for-grabs, reward type/currency, date preview).
- `components/MainNav.tsx` — the header navigation. `NAV_ENTRIES` is the single list of pages: a new route gets its link by being added there, as a page of its own or inside a group.
- `family/FamilyMembersList.tsx` — member management with photo upload (crop), drag-and-drop reorder (Atlaskit PDND), role and PIN configuration.
- `tasks/TaskSeriesChecklist.tsx` — renders the rolling-queue task list inside a chore row, including nested sub-tasks, file/note previews, and a completion fireworks animation.
- `money/MemberAllowanceDetail.tsx` — the full envelope finance UI for one member.
- `countdown/` — `useCountdownRunner.ts` reads the day and owns every write to a run; `RunnerPanel.tsx` draws one person's countdown; `FocusedCountdownPage.tsx` is the page shell. `chores/SequenceTimeline.tsx` is the separate parent-facing plan view at `/chores/all`.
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

All of it is in `packages/data/src/`, and the web, the phone and the server run the same code. `lib/chore-utils.ts`, `lib/task-scheduler.ts`, `lib/chore-completion.ts` and `lib/routine-mutations.ts`, which older documents point to, are InstantDB's.

- **When a chore is due** (`chores/occurrences.ts`): `rrule` recurrence, less paused, ended and called-off days, worked out from the version of the chore in force that day (`chores/versions.ts`). An edit applies from a date and leaves earlier days as they were.
- **Whose turn it is** (`chores/turns.ts`): rotations, and who stands in during time off. `chores/schedule.ts` answers who a chore falls to on a day.
- **Checking off** (`chores/mutations.ts`, `chores/marking.ts`): `completeChore`, `reopenChore` and marking a chore not done. A completion's id is made from the chore, the person and the day, so two devices converge.
- **The family's day** (`chores/family-day.ts`): a day is a `YYYY-MM-DD` key, and today is the family's own, in its time zone and past its day boundary.
- **Countdown** (`chores/countdown.ts`, `chores/runner.ts`, `chores/runs.ts`): two clocks. The planner packs chores as late as their deadlines allow and is only the yardstick; the runner drives the ring from `stepStartedAt + durationSecs` and honors each timing mode's earliest-allowed gate. Specified in `docs/countdown-redesign.md`.
- **Routines** (`chores/routines.ts`, `chores/routine-writes.ts`): a routine's steps are chores in an order. A chore is folded into its routine's day-list row when it has a routine step *and* is hidden from the day list.
- **Task series** (`tasks/`): a rolling queue. Tasks advance as they are completed, not by the calendar; day breaks divide them into sittings.
- **Allowance** (`chores/allowance.ts`, `chores/payday.ts`, `chores/settlement.ts`): the weighted percentage of a period, fixed rewards for up-for-grabs chores, and settling and correcting a period. The device shows what a payment would be and the server checks it with the same code.
- **Money** (`finance/`): changed only by asking the server (`requestFinance`, `lib/server/finance.ts`).
- **Time machine** (`lib/time-machine.ts`): Dev/test utility that patches `Date` via a `localStorage` offset (`debug_time_offset`). Used extensively in tests; `packages/shared-core/src/time-provider.ts` exposes `getNow()` which tests can override.

### File storage

S3-compatible object storage (VersityGW beside PowerSync; the InstantDB version used MinIO). Authenticated server actions in `app/actions.ts` issue constrained presigned uploads, finalize attachment metadata, list/delete objects for parents, and sweep orphaned task uploads. The browser creates 64/320/1200px PNG avatar variants and uploads them with parent-authorized presigned posts; `POST /api/avatar-variants` is the authenticated multipart fallback. Configured via `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME` env vars.

### Monorepo workspace packages

- **`packages/shared-core`** (`@family-organizer/shared-core`): Pure TS utilities shared between web and mobile. Contains `chores.ts`, `date.ts`, `time-provider.ts`.
- **`packages/mobile-contracts`**: API contract types between the Next.js backend and the Expo mobile client.

### Mobile app (`mobile/`)

Expo/React Native app using Expo Router. Its reads and writes go through the data layer, over a local database opened by `mobile/src/powersync/platform.ts`. Next.js routes serve device activation, sessions, files, iOS Shortcuts, messages and money. Base URL configured via `EXPO_PUBLIC_API_BASE_URL` (defaults to `http://localhost:3000`). API client lives in `mobile/src/lib/api-client.js`.

- `mobile/app/_layout.js` gives a device the pages under `sync/` or the old ones, by what its server says. `DeviceSessionProvider` keeps the device's token.
- `mobile/src/powersync/PowerSyncHome.js` is the frame: it starts the session manager, checks in with the server, and mounts everything afresh when the person changes.
- **Built:** the tab bar, Today, Chores, Tasks, the countdown, the Calendar, Messages and Finance. [Roadmap 7.7](roadmap.md#77-the-app-built-new-on-powersync) has what is left.
- `InstantPrincipalProvider`, `FamilyAuthProvider`, the lock screen and everything under More outside `sync/` are InstantDB's.

## Test conventions

Test files live under `test/` and `e2e-sync/`:

- `*.node.test.ts` — Node environment (default vitest env)
- `*.dom.test.ts` — Browser environment; add `// @vitest-environment jsdom` at top of file
- `test/unit/` — Pure logic; `test/integration/` — route handlers and the gate, `proxy.ts`; `test/contracts/` — schema/permission regression guards; `test/dom/` — React component behavior
- `e2e-sync/` — Playwright browser flows, against a real sync service. `e2e/` is InstantDB's

Time-sensitive tests (recurrence, allowance periods, parent idle expiry) should use `test/utils/fake-clock.ts` rather than raw `vi.useFakeTimers()`.

Mock Radix UI primitives when testing form logic rather than UI internals.

## Environment variables

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_INSTANT_APP_ID`, `INSTANT_*`, `NEXT_PUBLIC_INSTANT_*` | **Deprecated.** The InstantDB app, which holds the family's real data. The build still needs the first one set; on a PowerSync deployment it is all zeros |
| `DEVICE_ACCESS_KEY` | Shared secret for device activation |
| `DEVICE_AUTH_COOKIE_DOMAIN` | Optional parent domain for activation-cookie SSO across sibling subdomains |
| `NEXT_PUBLIC_ENABLE_TIME_MACHINE` | Explicitly enable the debug Date patch in production (normally unset) |
| `S3_ENDPOINT` / `NEXT_PUBLIC_S3_ENDPOINT` | MinIO/S3 endpoints (internal/public) |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` / `S3_BUCKET_NAME` | S3 credentials |
| `DATABASE_URL` | Postgres |
| `DATA_BACKEND` | Must be `powersync`. Unset, the server shows the old InstantDB pages. Read at run time |
| `POWERSYNC_JWT_PRIVATE_KEY` / `POWERSYNC_JWT_KID` / `POWERSYNC_JWK_N` / `POWERSYNC_JWK_E` | The key the app signs sync tokens with, and its public half for the sync service. `node scripts/powersync/setup-env.mjs` prints all of these |
| `POSTGRES_PASSWORD` / `POWERSYNC_DB_PASSWORD` | For the Postgres and PowerSync services in `docker-compose.yml`'s `powersync` profile |
| `NEPALI_CALENDAR_CHECK` | `off` stops the server on PowerSync from reading published Nepali calendars and correcting its own by them |
| `BACKUP_DIR` / `BACKUP_KEEP_DAYS` / `BACKUP_OFFSITE_REMOTE` / `RCLONE_CONFIG_DIR` | For `scripts/powersync/nightly.sh`: where database dumps go, how long they stay, and the rclone remote they are copied to |
