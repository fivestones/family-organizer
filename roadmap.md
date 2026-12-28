# Family Organizer roadmap

The ordered list of everything left to build and where each piece is specified.

This file says **what to do next and how far along it is**. It does not define behavior. Each item links to the document that says when it is done.

**The app runs on PowerSync and Postgres only.** The InstantDB version was deleted on December 28, 2026, when the family's app moved ([7.8](#78-rehearsal-and-cutover)). Some older items were written for it and name its files: build those in the app as it is, or ask David.

## Next up

**Scope 7.7D · Large-family fixes.** Work through this queue first, before the remaining phone and browser work in [7.7](#77-the-app-built-new-on-powersync). David placed it here on December 21, 2026. The [three large-family walkthroughs](docs/chore-walkthroughs/large-families/README.md) are the baseline, and the [implementation plan](docs/chore-walkthroughs/large-families/implementation-plan.md) records David's decisions, the order of work and the checks. Like 7.7C, these changes apply only to the migrated app.

- [x] **[7.7D.1 · Money in the family's currency](docs/chore-walkthroughs/large-families/implementation-plan.md#1-money-in-the-familys-currency)** A main currency every money form starts from, no currency question with one answer, deposits into any envelope, reasons on disabled buttons, balances kept to the unit's precision, and no Simulated Date on payday.
- [x] **[7.7D.2 · Pay changes partway through a period](docs/chore-walkthroughs/large-families/implementation-plan.md#2-pay-changes-partway-through-a-period)** Prorate a mid-period raise by day, and show the split.
- [x] **[7.7D.3 · The chore form and the lists of chores](docs/chore-walkthroughs/large-families/implementation-plan.md#3-the-chore-form-and-the-lists-of-chores)** Pause dates right west of UTC, every-two-weeks jobs that reopen as saved, a first-due warning that means something, search across every status, titles told apart, copying a job, and a routine editor that asks who first.
- [x] **[7.7D.4 · The day list on phones and in big families](docs/chore-walkthroughs/large-families/implementation-plan.md#4-the-day-list-on-phones-and-in-big-families)** Previous and next day on a phone, named icon buttons, rows that fit at 390 px, the sync state on phones, lateness that reads right, and a Family view grouped by person.
- [x] **[7.7D.5 · Edits from a date](docs/chore-walkthroughs/large-families/implementation-plan.md#5-edits-from-a-date)** Store a job's versions so an edit applies from a date and paid history stays as it was.
- [x] **[7.7D.6 · Time off that covers only the days off](docs/chore-walkthroughs/large-families/implementation-plan.md#6-time-off-that-covers-only-the-days-off)** A stand-in for each job, turns owed back as an option, no refusal over an existing checkoff, routines that know who is away, and a dialog that lists only the jobs in the dates. Replaces 7.7C.7's advancing rotation.
- [x] **[7.7D.7 · Repeating time off](docs/chore-walkthroughs/large-families/implementation-plan.md#7-repeating-time-off)** Custody weeks and visiting children as repeating time away, covering every job and routine step.
- [x] **[7.7D.8 · Not today](docs/chore-walkthroughs/large-families/implementation-plan.md#8-not-today)** Skip a day's jobs, or give a person the day off, in one action. On a rotation, the skipped person's turn waits.
- [x] **[7.7D.9 · Checking off chores with nobody logged in](docs/chore-walkthroughs/large-families/implementation-plan.md#9-checking-off-chores-with-nobody-logged-in)** On any device nobody is logged in on, pick your name and check off chores. Anything more needs a full login. "Remember me" says whose device it is, and babies leave the login picker.
- [x] **[7.7D.10 · Headings that say whose and when](docs/chore-walkthroughs/large-families/implementation-plan.md#10-headings-that-say-whose-and-when)** "Patrick's chores for Monday, March 1", with the short date only where space is tight, throughout the new screens. Its first step, one shared way to write a day, comes before 7.7D.1.
- [x] **[7.7D.11 · The large families again](docs/chore-walkthroughs/large-families/implementation-plan.md#11-the-large-families-again)** Only after 1–10 pass, run the three families again from empty installs and compare.
- [x] **[7.7D.12 · A time of day for routine steps](docs/chore-walkthroughs/large-families/implementation-plan.md#implementation-log)** The routine editor asks for a time of day beside who and days, and a routine's countdown can start before it. Added by David on December 23, 2026, from what 7.7D.11 found.

**Scope 7.7C · PowerSync chores and allowance, done.** The [three household walkthroughs](docs/chore-walkthroughs/README.md) were its baseline. The [implementation plan](docs/chore-walkthroughs/implementation-plan.md) records the decisions, dependencies and acceptance checks.

- [x] **[7.7C.1 · First parent](docs/chore-walkthroughs/implementation-plan.md#1-first-parent)** Set up an empty household through the app with verified owner access. Done 20 December 2026 ([log](docs/chore-walkthroughs/implementation-plan.md#implementation-log), [operator steps](docs/powersync-first-parent.md)).
- [x] **[7.7C.2 · Dates and recurrence](docs/chore-walkthroughs/implementation-plan.md#2-dates-and-recurrence)** Align the day list, weekly forms, calendar, allowance windows and local payout dates. Done 20 December 2026 ([log](docs/chore-walkthroughs/implementation-plan.md#implementation-log)). The countdown now uses the family day. Timing windows and task series still use the device clock.
- [x] **[7.7C.3 · Settlement and corrections](docs/chore-walkthroughs/implementation-plan.md#3-settlement-and-corrections)** Reconcile late work, skipped periods and fixed rewards with the ledger exactly once. Done 20 December 2026 ([log](docs/chore-walkthroughs/implementation-plan.md#implementation-log)). 7.7C.4 handles partial overlaps after a schedule change.
- [x] **[7.7C.4 · Family payday and fixed rewards](docs/chore-walkthroughs/implementation-plan.md#4-family-payday-and-fixed-rewards)** Replace existing allowance schedules with a household default, allow individual overrides and include rewards-only children.
- [x] **[7.7C.5 · Shared devices and names](docs/chore-walkthroughs/implementation-plan.md#5-shared-devices-and-names)** Fix switching, wrong-person defaults, ambiguous taps and phone layout. Keep assisted checkoffs.
- [x] **[7.7C.6 · Early completion](docs/chore-walkthroughs/implementation-plan.md#6-early-completion)** Confirm future credit explicitly and count it on the due day.
- [x] **[7.7C.7 · Time off and advancing rotations](docs/chore-walkthroughs/implementation-plan.md#7-time-off-and-advancing-rotations)** Exclude people for a period, pass turns to available participants and advance from the substitute.
- [x] **[7.7C.8 · Parent workload and joint chores](docs/chore-walkthroughs/implementation-plan.md#8-parent-workload-and-joint-chores)** Review missed work, record joint jobs and pay several children without duplicate credit.
- [x] **[7.7C.9 · New walkthroughs after all fixes](docs/chore-walkthroughs/implementation-plan.md#9-new-walkthroughs-after-all-fixes)** Only after 1–8 pass, repeat the three households from empty installs and publish separate comparisons. Done 21 December 2026 ([comparison](docs/chore-walkthroughs/repeat/README.md), [log](docs/chore-walkthroughs/implementation-plan.md#implementation-log)). The stock night window that blocked a new household's first save is fixed. Two small problems remain open, [listed in the comparison](docs/chore-walkthroughs/repeat/README.md#still-open).

After 7.7D, return to the remaining Scope 7.7 migration work. Carry the new behavior into the PowerSync phone screens as they are built.

**Where things are written down**

| Document | What it holds |
| --- | --- |
| [docs/chore-walkthroughs/large-families/implementation-plan.md](docs/chore-walkthroughs/large-families/implementation-plan.md) | The large-family fixes: decisions, order of work and checks ([7.7D](#next-up)) |
| [docs/countdown-redesign.md](docs/countdown-redesign.md) | The countdown runner specification ([Scope 2](#scope-2--the-countdown-redesign)) |
| [docs/app-system-reference.md](docs/app-system-reference.md), [docs/chores-task-series.md](docs/chores-task-series.md), [docs/calendar-system.md](docs/calendar-system.md), [docs/allowance-finance-system.md](docs/allowance-finance-system.md), [docs/additional-app-areas-reference.md](docs/additional-app-areas-reference.md) | What the app does today |
| [docs/chore-scheduling-extras-plan.md](docs/chore-scheduling-extras-plan.md) | Chore end dates, extra days and breaks ([Scope 4](#scope-4--chore-scheduling-extras)) |
| [docs/organized-aspirational-features.md](docs/organized-aspirational-features.md) | The unordered idea backlog. Items graduate from there into a numbered scope here once they have a specification |
| [docs/audit-2026-07-*.md](docs/) | What the July 2026 audits found, fixed, and deliberately left alone. Their implementation logs are the record of what was built |
| [CLAUDE.md](CLAUDE.md) | Architecture, commands, and conventions |
| [docs/dependency-maintenance.md](docs/dependency-maintenance.md) | Security updates and deployment dependency cleanup ([Scope 0](#scope-0--dependency-maintenance)) |
| [docs/powersync-migration.md](docs/powersync-migration.md) | The move off InstantDB to PowerSync and Postgres: decisions, target design, phases ([Scope 7](#scope-7--the-move-to-powersync)) |
| [docs/discuss-anything.md](docs/discuss-anything.md) | Messages that point at things, the filter, tasks as one stream, and bringing someone in ([Scope 8](#scope-8--discuss-anything)) |
| [docs/countdowns-together.md](docs/countdowns-together.md) | Countdowns that don't scold, runs for the whole family, the TV, music and races ([Scope 9](#scope-9--countdowns-together)) |
| [docs/upgrade-from-instantdb.md](docs/upgrade-from-instantdb.md) | For anyone running their own copy: how their data moves, and how to try it on their own data today |

**How to use it**

1. Start with the first unchecked item in [Next up](#next-up), unless David asks for something else. Once that queue is complete, follow the scope order below. Within a group, items are roughly in dependency order.
2. Claim it in [docs/CURRENT.md](docs/CURRENT.md).
3. Read the specification sections it links to.
4. Build it with its tests.
5. Check it off here, and record what was built in the specification's implementation log, in the prose style the audits use.
6. If the work shows the specification to be wrong or incomplete, correct it in the same change. Ask David first when the correction changes behavior.

Items marked **(you)** need David's own devices, two people, or real-world timing. Don't attempt them — note that they are waiting and carry on.

Status marks: `[ ]` not started · `[~]` partly done, with a note saying what is left · `[x]` done.

## Scopes

0. **Dependency maintenance.** Critical security updates first, at David's request on 12 October 2026; the remaining dependency cleanup follows in the order below.
1. **Done.** The shipped app and the four July 2026 audits.
2. **The countdown redesign.** The remaining cleanup and device checks are tracked in 2.4 and 2.6.
3. **The correctness sweep.** The real defects filed in the idea backlog, plus resolving `isJoint`. Small and bounded.
4. **Chore scheduling extras.** End dates, extra days and breaks. The specification exists but predates two quarters of change, so it is audited before it is followed.
5. **Promoted audit ideas.** The three the July audits left open that are worth doing next.
6. **Unscheduled.** Everything else talked through but neither built nor ordered. Items move from here into numbered scopes after David decides where they belong.
7. **The move to PowerSync.** Instant Cloud stops on 31 August 2027. The app is rebuilt on PowerSync and Postgres natively, not adapted to them. Planned on 12 October 2026 and revised the same day after a review. The migrated web pages are built, and the 7.7C chore and allowance fixes are done. Done on December 28, 2026, but for the checks that wait for David.
8. **Discuss anything.** Any message can point at anything in the app, and a task's notes, hand-ins and feedback become one stream with it. Specified and approved by David on December 28, 2026. The family has moved, so it can start.
9. **Countdowns together.** The countdown stops scolding, and a run can be for the whole family, on every device and the TV. Agreed with David on December 28, 2026.

**Scope 7 is worked ahead of the unfinished product work in Scopes 4–6**, by David's decision of 11 October 2026 — it has a deadline and they do not. It is numbered last only so that no existing link breaks. Scope 0's remaining items can run alongside it, with one exception noted there.

---

## Scope 0 — Dependency maintenance

[docs/dependency-maintenance.md](docs/dependency-maintenance.md) defines the checks and records the updates. Deprecation warnings and security advisories are tracked separately; the first item takes priority over product work.

- [x] **Resolve critical audit findings.** Patch Next.js, XML parsing (including inherited copies), Vitest/coverage, and the `tar` and `shell-quote` dependency chains. Verify with a fresh audit, typechecks, tests and a production build.
  - Completed 12 October 2026: zero critical findings in the whole-monorepo audit; 1,074 tests, typechecking, the Node 20 Docker build and container/worker smoke checks passed. Versions and the temporary install-helper override are recorded in the specification's implementation log.
- [x] **Review and resolve the remaining web/server security findings.** Prioritize reachable production code, then build/test tooling; record any remaining advisory with its dependency path and reason.
  - Done December 25, 2026: 59 findings to 23, none critical. [What is left, and why](docs/dependency-maintenance.md#december-25-2026--the-remaining-web-and-server-findings).
- [ ] **Exclude mobile tooling from the Docker install.** Install the root web app and required shared workspaces without Expo/React Native; verify the standalone website and calendar worker still build and run.
- [x] **Remove unused dependencies.** Start with `react-beautiful-dnd`, checking source usage before removal and retaining the existing Pragmatic Drag and Drop behavior.
  - Done December 25, 2026: `react-beautiful-dnd` and `minio` are gone.
- [ ] **Modernize the PDF dependency chain.** Remove the obsolete optional `canvas` install chain; keep PDF preview/highlighting and the served worker compatible, and verify a real document in the browser.
- [ ] **Upgrade Expo/React Native together.** Follow the Expo compatibility matrix, rerun mobile typechecks/lint/bundling, and leave device checks explicitly for David.
  - Do this separately from the sync library change, either before the [phone development build](#72-one-slice-end-to-end) or after cutover. The [native spike](#70-the-spike) passed on Expo 54.
- [ ] **Retire framework deprecations.** Plan the web app's React 19 upgrade and Next's `middleware` → `proxy` migration, checking component-library compatibility and preserving device authorization before implementation. Both warnings appeared in the patched Docker build.

---

## Scope 1 — Done

The shipped surface is recorded in the reference documents above. In outline: the chore dashboard and inventory, task series with the rolling-queue scheduler and rich-text editor, the Gregorian/Nepali calendar with Apple CalDAV sync, envelope finance and allowance distribution, messaging, history, the file manager, the PIN/principal auth model, and the Expo iPhone app.

**The July 2026 audits are closed.** All four — [task series/login/nav](docs/audit-2026-07-task-series-login-nav.md), [chores](docs/audit-2026-07-chores.md), [finance/allowance](docs/audit-2026-07-finance-allowance.md), [remaining areas](docs/audit-2026-07-remaining-areas.md) — reconciled on 16 July 2026 with 130 test files / 839 tests, `tsc --noEmit`, a clean Expo lint, the hosted Instant permission matrix, and a production build passing. Each audit's "Improvement ideas (not defects)" section was deliberately left open; those ideas are carried in [Scope 5](#scope-5--promoted-audit-ideas) and [Scope 6](#scope-6--unscheduled).

---

## Scope 2 — The countdown redesign

[docs/countdown-redesign.md](docs/countdown-redesign.md) is the specification. It replaces the current planner — which schedules chores as late as possible and treats working ahead as an override — with a runner: start, a step gets a timer, finish it, the next begins, stop when you like. Nine decisions are settled; the three remaining questions are deliberately deferred to real use and block nothing.

The current `/countdown` page keeps working off the planner while the runner lands underneath it, so no phase leaves the app broken.

### 2.1 Schema and engine split

- [x] **The run record.** Add `countdownRuns` to [instant.schema.ts](instant.schema.ts) and member-scoped rules to [instant.perms.ts](instant.perms.ts), following the pattern the July audit applied to `choreCompletions` ([spec](docs/countdown-redesign.md#the-run-record)).
  - One row per member per family day: the live step, `stepStartedAt`, extension state, `lastInteractionAt`, `stoppedReason`.
  - A kid may write only their own run.
  - Push both with `instant-cli`.
- [x] **Split the engine into runner and planner** ([spec](docs/countdown-redesign.md#two-clocks)). The runner clock drives the ring from `stepStartedAt + durationSecs`; the planner keeps right-to-left deadline packing but only answers "am I ahead, and will I still make my hard deadlines".
  - The 42 existing engine tests ([engine](test/unit/packages/shared-core-chore-countdown-engine.node.test.ts), [golden scenarios](test/unit/packages/shared-core-chore-countdown-scenarios.node.test.ts)) cover the planner; keep them passing and add a runner suite beside them.
  - Done: [the runner](packages/shared-core/src/chore-countdown-runner.ts) and [its 63 tests](test/unit/packages/shared-core-chore-countdown-runner.node.test.ts).
- [x] **Honour the earliest-allowed gate** ([spec](docs/countdown-redesign.md#the-earliest-allowed-gate)). Every timing mode already resolves a floor; the runner must consult it. Today `handleStartNow` performs no check at all.
  - The runner honours it. `handleStartNow` itself goes when [2.2](#22-the-runner-ui) rebuilds the page on the run record.
- [x] **Untimed steps** ([decision 4](docs/countdown-redesign.md#decisions)). A step with no duration shows no ring and advances on tap. This also ends the silent dropping of chores that have timing but neither duration nor weight.
- [x] **Route countdown completions through the canonical path.** Both countdown completion paths bypass `toggleChoreDone`, so they write no history event, no `markedBy` link, and skip the up-for-grabs claim guard — chores finished on the countdown are invisible in `/history`.

### 2.2 The runner UI

- [x] **Rebuild `/countdown` around the run record** ([FocusedCountdownPage.tsx](components/countdown/FocusedCountdownPage.tsx)): start, advance, stop, untimed steps. Keep [RadialTimer](components/countdown/RadialTimer.tsx).
- [x] **The page owns its own background.** Every string is `text-white` but the page renders in the light app shell; its only dark backdrop is a `fixed inset-0 -z-10` gradient painted from inside `RadialTimer`, so loading, error, "No Countdown Chores" and "All Done!" are white on white.
- [x] **Ahead/behind and the deadline forecast**, replacing the single-slot delta that is currently labelled as a stack total.
- [x] **The "+5 min" control** on the running step ([spec](docs/countdown-redesign.md#step-overrun-and-abandonment)).
- [x] **Overrun and abandonment**: count up and wait, then the "Still working on this?" ladder, then auto-stop with `stoppedReason`. Idleness belongs to the run, not the device.
- [x] **Several people at once.** One run row per member, so a shared tablet can show more than one.

### 2.3 Routines

- [x] **`routines` and `routineSteps`** ([spec](docs/countdown-redesign.md#routines)), the join carrying step position, mirroring the existing `choreAssignments` ordering pattern.
- [x] **Both creation paths**: point a routine at existing chores, or type new steps and have the chores created. Routine order supersedes `after_chore` chaining.
- [x] **`onStepOverrun`** per routine: `wait` or `advance`.
- [x] **Day-list visibility** ([spec](docs/countdown-redesign.md#day-list-visibility)). Membership gates, the optional chore flag modifies, defaulted by creation path. The day list shows one collapsed routine row with its own XP contribution.
- [x] This closes **Routine manager** in the aspirational backlog ([§ Integrations](docs/organized-aspirational-features.md)).

### 2.4 Cleanup

- [x] **Delete `choreManualStarts`** — entity, permissions and both call sites. It is keyed by `choreId` alone so one kid's start shifts everyone's timeline, is never upserted, and is writable by any family principal.
  - Done in the code, [instant.schema.ts](instant.schema.ts) and [instant.perms.ts](instant.perms.ts).
  - The hosted entity and its rule were left. Dropped on December 27, 2026: InstantDB is deprecated, and they go with it.
- [x] **Delete the collision machinery** — `CollisionDecisionDialog`, `detectCollisions`, `applyCollisionDecisions` and the split/resume `isResume` handling. An overlap becomes a forecast line.
- [x] **Delete the `buffer` slot state.** Declared, styled and filtered for in five places; never emitted by the engine.
- [x] **Stop showing countdown pills on non-today dates.**
- [x] **Fix the chore form's pre-save lint.** It builds `between_times` as flat `{startTime, endTime}` while the save path and resolver both use `window: {…}`, so the chore being edited is excluded from its own overflow warning.
- [x] **Retire `autoMarkCompleteOnCountdownEnd`** ([decision 8](docs/countdown-redesign.md#decisions)) and remove it from [CountdownSettings](components/CountdownSettings.tsx).

### 2.5 Mobile

- [x] **A countdown screen in the Expo app.** The engine lives in `shared-core` precisely so mobile can use it; today mobile has no countdown at all.

### 2.6 Checks for you

Everything above this line in Scope 2 is built. None of it has been run in a browser or on a device — the tests, the typecheck, the production build and the iOS bundle are what stand behind it — so the first check is simply to use it.

- [ ] **(you)** Open `/countdown`, `/routines` and the phone's countdown and look at them. Say what reads wrong, looks wrong or feels wrong.
- [ ] **(you)** Run a real morning routine on two devices at the same time, and say whether the two timers read correctly from one run record.
- [ ] **(you)** Work four afternoon chores forward from the morning and say whether the queue carries you the way you described it.
- [ ] **(you)** Tune the overrun numbers after a week of real use — the 5 min / 50% / 10 min / 2–3 extensions figures in the specification are starting values.
- [ ] **(you)** Say whether a gated step mid-queue should be skipped and resurfaced, or should block the queue.
- [x] **(you)** Delete the hosted `choreManualStarts`. Dropped on December 27, 2026: InstantDB is deprecated, and nothing more is pushed to it.

---

## Scope 3 — The correctness sweep

Four of these are filed in [the idea backlog](docs/organized-aspirational-features.md) under "Bugs, Correctness Issues, and Behavior Gaps", which is the wrong place for them — they are defects, not aspirations. The fifth resolves a flag that currently does nothing. Small, bounded, and worth clearing before anything larger starts.

- [x] **Non-monetary up-for-grabs rewards are never deposited.** They appear in the allowance-distribution calculation but no deposit follows, while monetary rewards pay correctly. This is money that is earned and not paid, so it leads the scope.
  - Already fixed when this was written: the July finance audit paid fixed rewards in every earned unit ([§1.4](docs/audit-2026-07-finance-allowance.md)), and a non-monetary unit is paid the same way as a foreign currency. Checked on 11 October 2026 from the calculation through to the ledger write. The one untested link — the page splitting a period into its allowance amount and its other units — is now a single helper with tests, used by both payout buttons.
- [x] **`familyMemberDetail` Total Balance hangs when a unit is undefined.** Create a currency with no exchange rate or type, deposit money in it, and Total Balance never finishes loading. Needs a defined behavior for an undefined unit rather than an unresolved promise.
  - The figure was computed, but "Calculating…" stayed up until a background rate refresh changed the cached rates — which it never does for a currency the rate service has not heard of. The defined behavior now: a balance with no usable rate is left out of the total and shown beside it, the figure appears as soon as cached rates are applied, and a pair is sent for refresh at most once every ten minutes. The calculation is [lib/combined-balance.ts](lib/combined-balance.ts), with tests.
- [x] **Up-for-grabs completion tells the truth to everyone.**
  - A kid who finds the chore disabled is told who claimed it, instead of just being blocked.
  - The completer's own chore list stops striking the title through — for them it is done, not unavailable.
  - The "who did it" message already existed, behind a natively disabled button that swallowed the tap. The avatar now takes the tap and explains, and the row's "Up for Grabs" label becomes "Claimed by …" so nobody has to tap to find out.
- [x] **Allowance-distribution reporting for up-for-grabs** is laid out so the period's fixed rewards and weight-based share read clearly ([audit §6](docs/audit-2026-07-finance-allowance.md)).
  - Each period now reads as a sum: the chore share (weight done, percentage, and how much of it came from up-for-grabs chores), the fixed rewards in every unit, and what the period pays — which follows the amount box as it is edited.
- [~] **Resolve `isJoint`.** The chore form offers it, the schema stores it, and the countdown engine propagates it, but the XP maths ignores it entirely. Either split the weight among completers or remove the control until it means something ([chores audit §6](docs/audit-2026-07-chores.md)).
  - **(you)** Left for David, because either answer changes behavior, and one of them changes money: XP sets the weight-based allowance, so splitting a joint chore's weight would pay each participant less than they are paid today.
  - What the flag does today is more than nothing — a joint chore is labelled "with …" in each person's list, and the planner starts it for everyone at the same time — so removing the control would take those away too.
  - Done meanwhile: the form now says so, including that each person still earns the full XP, so the control no longer implies a sharing it does not do.
  - Recommendation: keep it as it is now. If splitting is wanted, it should apply only to completions made after the change, so no past period is repriced.
- [x] **Empty-envelope deletion** asks only for confirmation instead of asking where to transfer funds that do not exist.
  - An envelope whose balances are all zero is now a plain "are you sure". If it is the default, the one question left is which envelope becomes the default.
- [x] **(you)** **Decide what the two undeclared calendar attributes are.** Dropped on December 27, 2026: InstantDB is deprecated, so nothing is pushed to it and they go with it. As it was written: The hosted app has `calendarSyncCalendars.ctag` and `calendarSyncCalendars.syncToken` (both optional JSON); [instant.schema.ts](instant.schema.ts) declares neither, and no code reads or writes them — the sync code uses `lastCtag` and `lastSyncToken`. Found on 11 October 2026 while pushing `countdownRuns`. Either declare them or delete them from the hosted app. Until then a plain `instant-cli push schema --yes` would delete them, because a field missing from the file is a deletion — see the note under Commands in [CLAUDE.md](CLAUDE.md).
  - The [PowerSync plan](docs/powersync-migration.md#what-is-added-and-what-is-left-behind) proposes not carrying them over, since nothing reads them. If that stands, the only thing left to decide here is whether to delete them from the hosted app before then.

When each is fixed, remove it from the idea backlog's bug group rather than leaving two records of it. Done for all four; the group is now empty and has been removed.

---

## Scope 4 — Chore scheduling extras

**Its plan was written against the InstantDB version.** The PowerSync version has since gained time off, skipped days and edits that apply from a date, so audit the plan against `packages/data/src/chores/` first.

[docs/chore-scheduling-extras-plan.md](docs/chore-scheduling-extras-plan.md) covers chore **end dates**, **extra days**, and **breaks**. All three outcomes are wanted. It was audited and rewritten on 11 October 2026, and the audit changed the picture: end dates already exist, as the end condition of a chore's recurrence; breaks exist one at a time, as a pause with a resume date; only extra days are missing outright. `allowExtraDays` sits in the schema referenced by nothing.

The old plan's file-by-file instructions were written before the schedule engine was rebuilt and are replaced. What is left to build waits on two questions for David, set out at the end of the plan.

- [x] **Audit the plan against the current code** before following any of it. Confirm which of its seven named files still own the behavior it assigns them, whether its scheduling-priority rules still agree with `lib/chore-schedule.ts` and `packages/shared-core/src/chores.ts`, and how end dates, extra days and breaks must interact with the occurrence and rotation caches. Correct the document in place and note the date of the audit at its top.
  - Done. The plan is rewritten from the code. The scheduling logic is no longer in `lib/chore-utils.ts`: there are two occurrence engines, each with its own caches, and several callers — task series among them — hand the engine a cut-down schedule that would silently ignore a new field.
- [x] **End dates** — inclusive; the chore stops appearing after the date.
  - Already shipped, in a different shape from the old plan: Repeat → *End on date* in the chore form, and *End chore* in its schedule actions, both write the recurrence's end condition. No `endDate` field is needed or wanted. Inclusive in both engines, now [pinned by tests](test/unit/lib/chore-end-date.node.test.ts).
- [ ] **(you)** **Answer the plan's two questions** ([Questions for David](docs/chore-scheduling-extras-plan.md#questions-for-david)): whether a pause with a resume date should become a break, and whether an extra day takes a turn in a daily rotation. Both decide what is written to the schema, so they come before the build.
- [ ] **Extra days** — one-off additional days beyond the recurrence.
- [ ] **Breaks** — single days or ranges where the chore is paused; these override everything, extra days included.
- [ ] **Remove the dead `allowExtraDays` schema field** once extra days have a real representation.
- [ ] This closes **Chore end dates, pauses, restarts, and schedule changes** and **One-off and exception-day chore changes** in the idea backlog.

---

## Scope 5 — Promoted audit ideas

Left open by the July audits as product decisions; chosen on 11 October 2026 as the three worth doing next.

- [x] **Nav grouping** ([audit part 8](docs/audit-2026-07-task-series-login-nav.md)). Twelve top-level links collapse into an unlabeled overflow menu on a tablet in portrait. Group them — Chores/Tasks · Calendar · Money · Admin — so the common four stay visible. This is a wall-tablet app, so it costs something every day.
  - Fourteen links are now six entries: Dashboard · Chores ▾ · Calendar · Money ▾ · Messages · Admin ▾. A group's label is still a link to its everyday page (Chores, Finance), so nothing common costs a second tap; the chevron holds the rest. Whatever does not fit goes into a menu that keeps the group headings. Routines, which had no link at all, is under Chores.
  - **(you)** Not seen in a browser. Say whether Dashboard and Messages belong at the top level, and whether the order is right.
- [~] **Parent review inbox with a nav badge** ([audit part 8](docs/audit-2026-07-task-series-login-nav.md)). Every `needs_review` item across all series on one screen, with one-tap approve and grade. `TaskBinsReview` is close but is series-centric rather than "what needs me now"-centric; a badge count on the Task Series nav entry closes the loop.
  - Done: `/task-series/review` has a **To Review** view — every `needs_review` task across all series, longest-waiting first — with a one-tap Approve on each card and one-tap grades from the default grade type (letter steps or stars). `?view=review` opens it directly.
  - **Left: the nav badge.** `countTasksNeedingReview` in [lib/task-bins.ts](lib/task-bins.ts) is written and tested for it; it still needs a parent-only query and a badge on the Chores group in [MainNav.tsx](components/MainNav.tsx) linking to `/task-series/review?view=review`. Not seen in a browser. [8.5](#scope-8--discuss-anything) includes it, if it has not been done by then.
- [ ] **A Claim state for up-for-grabs chores** ([chores audit §6](docs/audit-2026-07-chores.md)). Claimed → doing → done, instead of instant completion. It removes the race at the UX level rather than only at the data level, where deterministic completion IDs already converge concurrent claims, and it lets a parent see who committed to what. Build it after [Scope 3](#scope-3--the-correctness-sweep)'s up-for-grabs work so the two do not fight over the same screens.

---

## Scope 6 — Unscheduled

Everything below has been talked through but is neither built nor ordered. **Nothing here is scheduled**; items move up into numbered scopes once David decides where they belong. Recorded so none of it is lost.

### 6.1 Deliberately-open audit ideas

Classified in July 2026 as product decisions rather than defects. The three promoted on 11 October are in [Scope 5](#scope-5--promoted-audit-ideas).

- **Chores** ([audit §6](docs/audit-2026-07-chores.md)): rotation transparency — show "Next: Eli (Tue), Fay (Wed)" on rotating chores and add a swap-turns action that writes an explicit override instead of forcing exdate tricks; surfacing `completedBy` vs `markedBy` when they differ.
- **Task series** ([audit part 8](docs/audit-2026-07-task-series-login-nav.md)): a kid-facing Today mode for `/tasks`; a work-ahead affordance on the empty state; series templates; paste-with-day-markers import; deferred-task visibility, so a task with a future `deferredUntilDate` shows greyed as "returns Mon" instead of vanishing; unifying the five structurally-similar `Task` types into one `shared-core` base.
- **Accessibility**: re-enable pinch zoom now the app shell is fixed.
- **Task dependencies**: a dependency-editing UI remains an explicit product decision; only the cycle crash was fixed.
- **Maintainability, named but not scheduled**: `Calendar.tsx` (~4,600 lines) to be split per view the next time it is touched; `MemberAllowanceDetail.tsx` (1,192 lines) consolidation; the allowance-distribution calculation extraction.

### 6.2 The idea backlog

[docs/organized-aspirational-features.md](docs/organized-aspirational-features.md), 64 open items in eight groups. Counts as of December 27, 2026:

| Group | Open | Notes |
| --- | --- | --- |
| Dashboards, daily views, and wall displays | 6 | |
| Goals, progress, and motivation | 3 | |
| Chores, scheduling, and chore views | 12 | Two close with [Scope 4](#scope-4--chore-scheduling-extras). Two came from the [large-family walkthroughs](docs/chore-walkthroughs/large-families/README.md) |
| Task series, to-dos, and homeschool workflows | 8 | |
| Calendar, events, views, and planning | 10 | |
| Finance, allowance, and money tools | 9 | The payday split rule came from the large-family walkthroughs |
| Search, communication, and family life | 11 | |
| Integrations, platforms, and extensibility | 5 | Routine manager closed with [Scope 2.3](#23-routines) |

The ninth group, "Bugs, correctness issues, and behavior gaps", is gone: its three entries were the defects in [Scope 3](#scope-3--the-correctness-sweep), and each was removed as it was fixed.

### 6.3 Checks for you, carried from the audits

- [ ] **(you)** iPad PWA keyboard and backgrounding verification, left open by the app-shell fix ([audit item 7](docs/audit-2026-07-task-series-login-nav.md)).
- [ ] **(you)** Rotate or revoke the external exchange-rate credential and set the server secret — an operator action, not a code change ([finance audit §4](docs/audit-2026-07-finance-allowance.md)).

---

## Scope 7 — The move to PowerSync

[docs/powersync-migration.md](docs/powersync-migration.md) is the specification. Instant's team has joined OpenAI and Instant Cloud stops on **31 August 2027**. The app moves to self-hosted PowerSync in front of Postgres: Postgres is the database, each device keeps a local SQLite copy, and PowerSync syncs between them.

**The finished app is built for PowerSync, not adapted to it** (David, 12 October 2026): a relational schema designed as one, reads and writes in SQL, the server on database transactions, and nothing left in an Instant shape because it used to be Instant's ([the finished app](docs/powersync-migration.md#the-finished-app)). There is no compatibility layer.

It gets there on `main`, with the live app untouched ([how](docs/powersync-migration.md#how-the-app-gets-there)). **David decided on 13 October 2026 that the screens are built new, beside the old ones**: each page gets a second version straight on PowerSync, shown only on a PowerSync deployment, and the old screens are frozen until they are deleted in 7.9. The data layer is written once, on PowerSync. The server is done on Postgres (7.4, 7.6). The pages (7.7), the cutover (7.8) and the cleanup (7.9) were finished on December 28, 2026.

**The plan was revised on 12 October 2026, after a review** ([log](docs/powersync-migration.md#implementation-log)). A device keeps [one database per person](docs/powersync-migration.md#one-database-per-person). [The upload route](docs/powersync-migration.md#writes-the-upload-endpoint) judges a write by what the server holds and records every upload once. [Money is written only by the server](docs/powersync-migration.md#money-is-written-only-by-the-server). [Cutover has a protocol](docs/powersync-migration.md#the-cutover-protocol) for clients that are stale, offline or holding unsent writes. All of it is built.

**The app has moved,** so what was planned in case the deadline came first, an InstantDB of the family's own, is not needed.

**Where a check below says "on staging",** st.dat.im is still the place for it. fam.dat.im has the same version, with the family's real data in it.

### 7.0 The spike

A throwaway branch; its output is findings in the specification's log ([Phase 0](docs/powersync-migration.md#phase-0--the-spike)).

- [x] **Web**: PowerSync's web SDK in this app under Turbopack, in development and in the Docker build, with the service worker caching its files. Run it under Playwright in Chromium, Firefox and WebKit, in ordinary and private windows, with two tabs open.
  - Done on 12 October 2026 in a minimal Next 16.4 app with this app's build settings, not in the app itself, and with the standalone production build run directly rather than inside Docker. The storage modes work in all three engines; the in-memory one keeps nothing across a restart. Two findings for Safari, both from Playwright's WebKit and both provisional until tried on a real device: its private file system is unusable in a throwaway profile, so the fallback is needed; and its first sync over HTTP streaming took twenty seconds, so the web client connects by WebSocket ([log](docs/powersync-migration.md#implementation-log)).
  - Corrected by the review: starting with no network works in Chromium and Firefox, and **fails in Playwright's WebKit**. The first pass's test could pass on a leftover page.
- [ ] **(you)** Open the spike on an iPad and an iPhone — in a Safari tab, as a home-screen app, and in Orion — and in Firefox wherever the family uses it. Does it load, work offline, **start with no network**, and survive being closed and reopened? Leave one untouched for eight days and say whether its data is still there ([why the browser matters](docs/powersync-migration.md#browsers-and-devices)).
  - Waiting on a way to reach the spike from those devices over HTTPS — a browser only allows the storage and the service worker this needs on a secure address, so the Mac's plain LAN address will not do. `spike/README.md` on the `spike/powersync` branch says what to point the reverse proxy at. The staging hostname in 7.2 serves for this too, so the check can be made there instead.
  - Also watch the first ten seconds after opening it on the iPhone. In Playwright's WebKit, each page load spent those compiling the SQLite engine on most of the Mac's cores (measured December 22, 2026). If the phone gets warm, or is slow to respond just after opening, the app needs a lighter SQLite build or fewer full page loads. Not measured on a real device.
- [x] **Native SDK spike on Expo 54.** On 22 December 2026 an iPhone 17 and an iPad (A16) simulator each recovered an offline checkoff after a process restart and synced it to the other through PowerSync and Postgres. [Findings and build details](docs/powersync-migration.md#implementation-log).
  - The [7.2 phone build](#72-one-slice-end-to-end) is installed on David's iPhone. The spike used a test screen and simulated disconnection.
- [x] **Service**: self-hosted, Postgres storage, `edition: 3` and the timestamp text a device receives, a token signed with our own key, the three streams, a join table.
  - All as planned, on service 1.26.1 and Postgres 17. Timestamps need `timestamp_max_precision: milliseconds` to match what the app writes.
- [x] **Latency**: measure one device to another, and the replay of writes queued offline.
  - On one machine, so without a network: 1–3 ms locally; 870 ms to another device with the SDK's default upload throttle and 43 ms with it lowered; about 30 ms from a change made in Postgres. **(you)** The same over the real network is still to be felt on real devices.
- [x] **The query layer**: the chore-day read and the complete-a-chore write, in Kysely, Drizzle and plain SQL. Choose one.
  - Kysely, with reads written by default as flat indexed queries assembled in memory. On generated data that shape was much faster than one statement of correlated aggregates, and the library made no measurable difference. It is a starting point, not a rule: the comparison used generated data, counted rows without comparing fields, and has not been run on a phone. The real data and a phone are left to the slice.
- [x] **Switching principal** on a shared device, and **a refused write** end to end.
  - A refused write reverts on the device in under a tenth of a second. Switching the token under one shared database proved fragile, and the review replaced the design: a device keeps [one database per person](docs/powersync-migration.md#one-database-per-person).
- [x] **Test tooling**: choose the in-memory SQLite and in-process Postgres.
  - PowerSync's Node SDK, never connected, for the device side; PGlite for the server side, with the real Postgres for anything that needs two connections.
- [x] **The review's experiments**: a database per person; two people in two tabs; an upload that lies about being new; two kids claiming one chore offline; a retry after a lost answer; a start with no network in a fresh browser process.
  - All behaved as the revised design needs, except the WebKit start above. Without a record of uploads, a retry did overwrite another device's later correction ([log](docs/powersync-migration.md#implementation-log)).
- [~] Write the findings into the specification and revise the later phases.
  - The web, service and native simulator results are recorded. Add the physical device findings after the checks marked **(you)**.

### 7.1 The data layer, over Instant

**Closed on 13 October 2026 where it stood** ([Phase 1](docs/powersync-migration.md#phase-1--the-data-layer-over-instant)). David decided the rest of the app is built new on PowerSync, beside the old screens, so no other area is moved over Instant and no other old screen is edited.

- [x] Settings, unit definitions and the family roster's read: types, reads and mutations in `packages/data`, with an Instant implementation, and the old screens that use them moved onto it. It stays until 7.9.
  - **(you)** Still not seen in a browser or on a device. On the web: Settings — toggle a currency, save household scheduling, save countdown settings, switch the dashboard theme, set and remove the family photo — then the chore day and the countdown, which read those settings. Anywhere a balance is shown, to see that amounts still carry their symbols. On the phone: Chores, Routine markers, the countdown, Finance and the dashboard balances, and in More → Settings create a unit.
- [x] Nothing new reaches Instant: `test/contracts/instant-boundary.contract.node.test.ts` fails if a new file does.

### 7.2 One slice, end to end

One feature on PowerSync, on staging, on a copy of the real data, built with the code that will ship ([Phase 2](docs/powersync-migration.md#phase-2--one-slice-end-to-end)): the household settings, the units, the family roster, a day's chores, and completing, undoing and claiming a chore.

- [x] The tables those touch, as SQL migrations, with their part of the mapping and the import, loaded from the export already taken.
  - Done on 12 October 2026: six tables in `db/migrations/`, a migration runner, the mapping, the import and a verification that shares no code with the mapping. The real export loads and all fourteen checks pass ([log](docs/powersync-migration.md#implementation-log)).
  - 46 of the 357 chore completions belong to no chore. David confirmed on 13 October 2026 that they are left out; the import keeps them in a file beside its report.
- [x] Postgres and the PowerSync service in a compose profile for staging, with the setup of keys, roles and the publication.
  - Done on 12 October 2026 and run on this machine against the real export: a scripted device was sent all six tables. It showed that a generated column is sent once and never updated, so `has_pin` is now kept by a trigger ([log](docs/powersync-migration.md#implementation-log)). Not yet run on your server.
- [x] The app's own sessions for the kid, shared-kid and parent principals, the token route, and [one database per person](docs/powersync-migration.md#one-database-per-person): switching, the resting database, draining.
  - Done on 13 October 2026 below the screen: the server's sessions and routes, and a session manager shared by the web and the phone, tested with real local databases against the real routes. The web and phone bindings come with their items below.
- [x] The `family` stream for those tables and the refusal streams; [the upload route](docs/powersync-migration.md#writes-the-upload-endpoint) with its list of what may be written, the row lock and the record of uploads; the write rules for those tables.
  - Done. One rule is looser than today, in a kid's favor: a completion that was checked off and unchecked can be taken by another kid, where today an up-for-grabs chore stays stuck with whoever touched it first. David approved it on 13 October 2026.
  - Verified in the [walkthroughs](docs/chore-walkthroughs/README.md). A signed-in child can mark work for a sibling. PowerSync records the recipient and recorder separately. [7.7C.5](#next-up) keeps this behavior.
- [x] The data layer on PowerSync for settings, units, the roster and the chore day, beside the Instant implementation; the chore day's types and its mutations.
  - Done, with the history tables a completion writes to. Strict null checks were turned on for the whole repository to make this possible, as a type-only change of its own.
- [x] Web: the provider, worker files, storage chosen per browser, the configuration route that says which backend to use, the sync badge, the list of refusals, and a plain chore-day screen for staging.
  - Done at `/sync` on 13 October 2026. `npm run test:sync:e2e` runs it in Chromium, Firefox and WebKit against the real sync service, two tabs and a start with no network among the tests. All pass, except that Playwright's WebKit cannot be made to load a page offline, so that one case is left to a real iPad. The root layout now picks its frame by page, which touches every page of the live app. **(you)** Look the live app over once after deploying this: it should be exactly as it was.
- [x] **Phone development build.** The Expo app activates against the family server and opens the PowerSync chore day on a PowerSync installation. The iPhone and iPad simulator runs covered sign-in, checking off and undoing, a parent on a child's device, offline restart, competing claims and recovery. The [migration log](docs/powersync-migration.md#implementation-log) records the results and the two connection fixes.
  - **Family Sync** is installed and activated on David's iPhone 15 Pro. After the [25 December 2026 staging upgrade](docs/powersync-migration.md#implementation-log), the chore day appeared. An online checkoff and its undo reached Postgres and the web app, and switching to a child worked. So did a sibling's checkoff, and checkoffs made in airplane mode that survived a restart and arrived once. The message for a declined claim, missed at first, is now on the chore's own card. That message, a change made while the app was in the background, and a remembered child's view returning after a parent logged out all worked on the build with the Chores tab. The other native screens remain in 7.7.
- [x] The tests of [what the slice must show](docs/powersync-migration.md#phase-2--one-slice-end-to-end): a completion crossing between devices, online and offline; a kid's hostile uploads refused; two claims for one chore; a lost answer not applied twice; a parent signed out with writes waiting; a session ending with a queue; two tabs.
  - `npm run test:sync:live` runs devices through the real PowerSync service in Docker, with two uploads racing for one row on a real Postgres. `npm run test:sync:e2e` runs the web client in three browsers, two tabs among them.
- [x] One staging hostname over HTTPS through the reverse proxy, with `/powersync/` sent to the PowerSync service. [Staging guide](docs/powersync-staging.md).
  - Verified through `st.dat.im` on 25 December 2026. Both HTTP streaming and WebSocket clients received the schedules through the proxy on feynman.
- [ ] **(you)** Use it on an iPad and an iPhone, in Safari, as a home-screen app and in Orion: does it load, sync, work offline, and start with no network? Compare a few real chore days with the live app.
- [~] Revise the specification's later phases from what building it showed.
  - Done from what building and testing it showed: Phases 4, 5 and 7 now say what the slice already built and what is left. To be done again after it has been on real devices.

### 7.3 The schema and the data

[Phase 3](docs/powersync-migration.md#phase-3--the-schema-and-the-data).

- [x] The export script and its census, run read-only against the live app.
  - Run on 12 October 2026: 64,895 rows, of which 61,111 are the server's calendar sync log; what a device would hold is about 3,800 rows. The data is clean, and all ten references that are held twice agree with themselves ([log](docs/powersync-migration.md#implementation-log)).
  - **(you)** For an official copy as well, sign the Instant CLI in and run `npx instant-cli@latest backup download --latest`. Instant keeps seven nightly backups.
- [x] The rest of the schema as SQL migrations, following [the design rules](docs/powersync-migration.md#design-rules), with the mapping from every Instant attribute and link to its column, and a delete rule chosen for every relation.
  - Done on 13 October 2026, area by area, each with its migration, stream, device table, rules, mapping, verification and tests: the chore area, task series, money, content and dashboards, history, messaging with its two streams, the calendar, and the six tables only the server keeps. 55 tables in eleven migrations, 45 of them sent to devices ([log](docs/powersync-migration.md#implementation-log)).
  - **(you)** 112 rows belonging to tasks deleted in March 2026 are held back from the import, as the 46 orphaned completions are: 32 updates, 28 response fields, 44 answers and 8 files that no screen can reach ([log](docs/powersync-migration.md#implementation-log)). Say if any of it should be kept.
  - One member has four envelopes all marked as the default, and the import keeps the first. David, 13 October 2026: that is what the app did with them, so it is right. Four empty envelopes whose members were deleted are carried as they are.
- [x] Postgres and PowerSync in the production `docker-compose.yml`, with the cap on what replication may hold back, the health report, and the nightly dump copied off the machine.
  - Done on 13 October 2026. `scripts/powersync/nightly.sh` backs the database up, copies the dumps to an rclone remote and compacts PowerSync's storage; `/api/health` says how each is doing. Run for real against a throwaway stack, restore included; not yet from a scheduler, or to a real remote ([log](docs/powersync-migration.md#implementation-log)).
  - David's own backup will take the folder of dumps (`BACKUP_DIR`, `./backups` unless set), so production sets `BACKUP_OFFSITE_REMOTE=external` and the app copies nothing itself. **(you)** When Postgres is in production, schedule `scripts/powersync/nightly.sh` on the server and point your backup at that folder.
- [x] The client schema and its indexes, for every table.
  - Done with each table. The indexes are chosen from how each table will be read; they are checked against the plans of the real reads in 7.7.
- [x] The import script for everything, with [verification](docs/powersync-migration.md#moving-the-data) of rows, relations and money worked out from the raw export. Done when a fresh import of the live data verifies clean.
  - Done on 13 October 2026: the live export imports into Postgres 17 and all 102 checks pass. `node scripts/migrate/rehearse.mjs` does the same in-process, with nothing installed. With the real data loaded the sync service replicated every published table without an error; what a device holds was compared row by row only for the test fixtures.
  - The calendar import's log is 61,111 rows of which 8,679 are carried: the last thirty days, and every older run that failed or changed an event.
- [ ] **(you)** `/powersync/` on the app's own address sent to the PowerSync service by the reverse proxy, with response buffering off; and somewhere off the machine for backups.

### 7.4 Identity

[Phase 4](docs/powersync-migration.md#phase-4--identity). The slice's sessions, extended to everything that authenticates.

- [~] Every route that verifies an Instant token authenticates against the app's own sessions; routes under `/api/auth/` replace the six token routes.
  - Done for finance and messages, which serve a request made under a session from Postgres. The middleware now lets a phone, which has no cookie, through to the routes that check the device themselves. Calendar sync, the content queue, exchange rates, Shortcuts and the file actions followed the same day. Left: removing the six Instant token routes, which goes with the Instant code in 7.9.
  - **(you)** Read from the code and not tried: the phones' message and finance requests carry no cookie, and the live app's middleware turns such a request away. If sending a message or changing money from a phone has been failing, that is why; this change fixes it on the next deploy. Say whether it has been.
- [~] The session module complete on the web and the phone: expiry, revocation by a parent, and the list of writes waiting for someone to sign in.
  - The server's half of revocation is done: `DELETE /api/auth/members/<id>/sessions`. Left: the screens.
- [x] `has_pin` in place of a synced PIN hash, and a server route that sets a PIN.
  - `PUT /api/auth/pin`, for a parent. The family list calls it when it moves in 7.7.

### 7.5 Sync and the write rules

[Phase 5](docs/powersync-migration.md#phase-5--sync-and-the-write-rules). The slice's streams, upload route and rules, extended to every table.

- [x] The sync configuration complete: `family`, `messaging_member`, `messaging_parent`, and the two refusal streams.
  - Done with the schema on 13 October 2026. Membership of a thread is a subquery, which the sync service takes as written.
- [x] The write policy for every table a device may write, with [a behavioral case](docs/powersync-migration.md#the-write-rules) for every rule in Appendix B and for each way a device can lie or be late. Done when all pass against a real Postgres.
  - Done on 13 October 2026: `test/integration/server/write-rules-matrix.node.test.ts` sends every kind of write to each of the 37 writable tables as each of four kinds of person, 445 cases, and checks the database after each. It runs on the in-process Postgres; races run on Postgres 17 in `npm run test:sync:live`. Lying and lateness are shown on completions, not repeated per table ([log](docs/powersync-migration.md#implementation-log)).
- [x] The live permission matrix, ported case by case.
  - Each of its 34 refusals is a case in the matrix or beside it, bar three for a table that is not carried.
- [x] Pruning of the record of uploads.
  - After ninety days, at most once a day for each running server.

### 7.6 The server on Postgres

[Phase 6](docs/powersync-migration.md#phase-6--the-server-on-postgres). Each service is rewritten against Postgres beside its Instant version, keeping its function signatures.

- [x] Finance as locked database transactions, with the operation [the money rule](docs/powersync-migration.md#money-is-written-only-by-the-server) adds: reconciling a balance.
  - Done on 13 October 2026: `lib/server/finance.ts`, served by the existing route to any request made under the app's own session. Its races were run on Postgres 17. The database itself now refuses an archived default envelope ([log](docs/powersync-migration.md#implementation-log)). No screen calls it until the finance screens move in 7.7.
- [x] Messaging on unique constraints; calendar sync on advisory locks.
  - Done on 13 October 2026: `lib/server/messaging.ts` and `lib/server/calendar-sync.ts`, each beside its Instant version. The database keeps everyone in the family's thread and the parents in theirs. A calendar run holds an advisory lock, and writes nothing to an event that has not changed ([log](docs/powersync-migration.md#implementation-log)). Not run against a real Apple account.
- [x] Members and PINs, shortcuts, the content queue, exchange rates, the server actions.
  - Done on 13 October 2026, each beside its Instant version. The roster route is not carried: a device reads the roster from its own database.
- [ ] The report scripts rewritten; the backfill scripts removed.
  - Left for the cleanup in 7.9: both are run by hand by a developer, and the reports need a production Postgres to read.

### 7.7 The app, built new on PowerSync

**Current order.** [7.7C.1–9](#next-up) are done on the migrated app (21 December 2026). The walkthrough plan specifies the deliberate changes to the original parity target below. Keep that target for unrelated behavior.

[Phase 7](docs/powersync-migration.md#phase-7--the-data-layer-on-powersync). Each page gets a new version under `app/sync/`: its area's types, reads and mutations on the device's database, the page itself, and a browser test against the real sync service. Each ends with **(you)** using it on staging.

**A new page is the old page, identical.** David, 18 October 2026: "This is an identical looking app that is running based off of powersync instead of instantdb. The new version should look 100% identical to the old version, with 100% of the functionality." So each old component is copied whole and only its reads and writes change; a page is not done until a diff against the old file shows nothing else, apart from an obvious bug fixed and said so. The first pages fell short of this and are being brought up to it.

- [x] The frame: every page of the new app in one layout with its navigation, shown at the old page's address on a PowerSync deployment.
  - Done on 13 October 2026, and run in three browsers. A page with no new version yet says so. **(you)** After the next deploy to staging, `st.dat.im` shows the old header and navigation; Chores and Settings work, the rest say they are on their way.
  - Done on 19 October 2026: the frame's own pieces made the old app's — the sign-in dialog, the avatar menu at the top right, the parent gate with Open Login, "Remember me", the sync badge, the debug time widget — and `/activate` moved into the new app. A device with nobody signed in still shows the family's day, as David decided. **(you)** On staging: sign in as a kid and as a parent from the avatar menu, with and without "Remember me"; open a parent page as a kid and sign in from the dialog it opens; sign out; and activate a new browser at `/activate`.
- [x] Settings and the family: household scheduling, currencies, countdown, grade types, dashboard settings; the family list, with adding, editing, ordering and removing a member, photos and PINs.
  - Done on 13 October 2026: everything on the old Settings page but the dashboard's own settings, which wait for the dashboards.
  - David tried it on staging on 18 October: adding, renaming, reordering and removing a member, the PIN, a named window, a grade type and the default, and the Apple Calendar panel all work. Adding a photo failed: staging has no file storage at all (no MinIO and no S3 settings in its `.env`), so nothing can be uploaded there; production has it. The family list now shows each member's XP for today, as the old one always did; the new one had left it out.
  - Files are kept by VersityGW, at `/media/` on the app's own address (David's choice, 19 October). Staging has it, with the 76 files from the live MinIO copied in; every photo and attachment the data names loads there.
  - David added a member's photo from a browser on staging on 19 October, and it worked.
  - Done on 19 October 2026: the dashboard settings panel, with the dashboards. **(you)** On staging, the family photo, and attaching a file to a task.
- [x] The chore day in full: adding and editing chores, rotation, up for grabs, the routines and their manager, the countdown and the sequence view.
  - David on 18 October: chores showed, with no way to add one, no countdown and no sequence view. That screen was a stand-in and is gone.
  - Done on 18 October 2026, as the old components copied whole: `/chores`, `/chores/all` and `/tasks`. The day list with its sidebar, date carousel, view options, routine rows, household moments, countdown pills and warnings, the task preview on each chore, marking not done, parent backfill, the add and edit form with its timing, rotation, rewards and assignment preview, the schedule actions, the detail dialog, deleting with what it takes, the all-chores inventory with filters and arranging, the sequence view, the task checklist with its update panel, and the series editor it opens. Run in Chromium, Firefox and WebKit: nobody signed in cannot check off, a kid checks off their own chore and a sister's, a checkoff made offline is sent later, the app starts offline at `/chores`, and a parent adds a chore through the form. The rest has not been run in a browser. A grade a parent gives in the task dialog is now saved; the old checklist dropped it.
  - David on staging, 18 October: the detail dialog, editing a chore and `/tasks` work, and the sequence view looks right. It could not be scrolled past the bottom of the screen, which is fixed: it is in a column of fixed height and hid what overflowed it, so it was shrunk to fit and the rest cut off. The old screen has the same fault, by its code; it was not tried. The "Task series" link leads to the manager, which has not moved yet.
  - Done on 19 October 2026: the countdown (`/countdown`) and the routine manager (`/routines`), as the old components, over the countdown's runner written again on the data layer with its old suites ported, and routine writes that make a routine with its typed steps' chores in one change. Run in three browsers: a kid starts a countdown, finishes a step and the chore is done and the run moves on; sees a sister's countdown without being able to start it; a parent makes a routine of typed steps. A kid could check nothing off between midnight and the family day's boundary, as on the old page: the list judged the family's day past by the calendar date. Fixed here; the old page still has it.
  - **(you)** On staging: add a chore, check off and uncheck, check off a brother's or sister's as a kid, mark one not done, scroll the sequence view; run a countdown to the end, with more time and a stop; make a routine from chores you have and one from typed steps, then start it from the countdown.
- [x] Money: a member's envelopes, deposits, withdrawals and transfers, transaction history, goals, and allowance distribution.
  - Done on 13 October 2026: the money page, `/familyMemberDetail`, and run in three browsers. On 18 October it gained the old page's "Discuss this" button, which it had left out, and the family list its XP. Left: allowance distribution, which needs the chore day's sums. **(you)** On staging, as a parent: open a kid's money, deposit, withdraw, transfer between two envelopes and to another person, add an envelope with a goal, archive one, and look at the history. As a kid: rename your own envelope and choose your default.
  - Done on 19 October 2026: allowance distribution (`/allowance-distribution`), the old page over allowance periods worked out on the data layer and paid through the finance route. Run in three browsers: a parent pays a finished week, the ledger holds it and its chore is marked paid. Fixed: the old page looked for periods after whichever paid completion Instant returned first; it now starts after the last period paid, and never past unpaid work. **(you)** On staging, as a parent: pay a week, skip one, edit an amount and see the warning for an unusual one.

- [x] Messages, with the presence server module.
  - Done on 19 October 2026: `/messages`, the old page with its reads and writes on the data layer; who has a thread open and who is typing, kept in the server's memory where Instant's rooms kept it; and the old frame's message notifications. Run in three browsers: one kid types in the family thread, another sees them typing and then the message. Fixed as an obvious bug: the old notifications watched each person's own read marker, so they came when you read a thread elsewhere and never when someone wrote.
  - Done on 27 December 2026: written again to look and work like Signal, with the phone's ([log](docs/powersync-migration.md#implementation-log)).
  - **(you)** On staging, on two devices: write with a picture attached, and with a recording, and play it; react to a message, answer one, and change and delete your own; as a parent, ask everyone to acknowledge one with the flag, and acknowledge it as somebody else; start a conversation with one person and a group from "New message"; pin one, mute another and archive a third; and, as a parent, show the conversations you are not in. Let one device show notifications and see one come when the other writes.
- [x] Task series: the manager, the editor, the checklist in the chore day, responses and review.
  - Done on 18 October 2026: the checklist, its update panel and history, and the editor, which the chore day opens.
  - Done on 19 October 2026: the manager (`/task-series`), the editor's own pages, the review bins (`/task-series/review`) and `/my-tasks`, as the old components, with removing, copying, the series grade and the bins' logic on the data layer. Run in three browsers: a parent copies a series, opens the copy and deletes it, approves a hand-in from the bins; a kid sees their series on My Task Series. Fixed as obvious bugs: the manager showed a grade on a stand-in 0 to 100 scale whatever scale it was given on, and My Task Series took yesterday for today west of Greenwich.
  - **(you)** On staging: open `/task-series`, make a series, give it a person and a chore, copy one and delete the copy; review a hand-in from the bins with a grade; note a late task; as a kid, open My Task Series and bring a sitting forward, then undo it.
- [x] The calendar, with adding and editing events and the Apple calendar settings.
  - The Apple calendar settings moved with Settings on 13 October.
  - Done on 19 October 2026: `/calendar`, the old calendar, its event form and the header's calendar controls with their reads and writes on the data layer, and the views, detail dialog, drag and drop and recurrence dialog used as they are. Run in three browsers: a parent adds, renames and deletes an event, and the history holds all three; a kid sees an event on its day. Fixed: the old page loaded only events starting within a month of the weeks on screen, so a long event that began earlier went missing.
  - **(you)** On staging: drag an event to another day; make a weekly event, then move one occurrence, change "this and following", and delete one, the following, and all; give an event people and a new tag; try the year, day and agenda views, search and the filters; and look at an event brought in from Apple calendar.
- [x] What the family posts: announcements, house rules, the content queue.
  - Done on 19 October 2026: `/content`, the old page with its reads and writes on the data layer. Run in three browsers: a parent makes a queue and shows its item, posts an announcement, and writes a rule twice. Fixed: a file taken off an announcement or a queue item came back; writing a rule again lost its files; "Skip to next" behaved as if a whole queue length had passed.
  - **(you)** On staging: add a picture to an announcement and to a queue item, then take one off; let an announcement with an end date expire and show it again; make a queue that loops and skip through it; write a rule with a file, write it again, and look at its history.
- [x] History and files.
  - Done on 19 October 2026: `/history` and `/files`, the old pages with their reads on the data layer and the file manager's server actions under the person's session. Run in three browsers: an entry shows in the history with who did it; a parent uploads a file and it is listed.
  - **(you)** On staging: filter the history by person and by kind, open a task series' history from its page, and look at a hand-in and its feedback there; in Files, upload a picture, open it, delete one, and run the sweep of unreferenced uploads.
- [x] The dashboards.
  - Done on 19 October 2026: the two dashboards Home stopped drawing in March, kept at `/preview-retired-dashboards` for David to borrow from; `/childwidget` deleted. **(you)** Look them over there and say which parts to bring back.
  - Done on 19 October 2026: Home, the old dashboard page with each person's own view and the family's freeform dashboard with all nine of its widgets, edit mode, catalog, widget settings and themes; the header's view pill and edit button; the Settings panel; and the mini calendar and child widget pages. Run in three browsers: a parent opens the family view and its layouts are set up and drawn; a kid sees them and turns to a person's own view. Every page of the web app is now built on PowerSync.
  - **(you)** On staging: open Home on the iPad and a phone, switch between the family and personal views, and as a parent enter edit mode, move and resize a widget, add one from the catalog, change a person card's member, copy a layout from another width and reset one; choose who the personal dashboard is for, and arrange someone's widgets in Settings.
- [~] The phone, screen by screen, on the same data layer.
  - Done on 25 December 2026: the tab bar and the Chores tab, as the old ones copied whole ([log](docs/powersync-migration.md#implementation-log)). The one screen from 7.2 is gone. Tested over a local database with React Native stood in for. David has it on the iPhone, where the first looks turned up missing icons and squashed text, since fixed.
  - Done on 25 December 2026: Today, which the phone opens on. On a phone its four cards are one column; on a wider screen they are the old grid. A declined checkoff is told on its chore on the web as well as the phone, and says whose it was.
  - Done on 26 December 2026: Tasks with a series, a task and their history, and the countdown, whose logic is now one hook that the web's countdown is drawn from too ([log](docs/powersync-migration.md#implementation-log)). David looked at the round before this one and said that everything looks good.
  - Done on 26 December 2026: the Calendar, with every date of a repeating event and the choice of which dates a change is for ([log](docs/powersync-migration.md#implementation-log)). David tried it on the iPhone that day and said that overall it works well. His changes are built and not seen yet: a month view that is two calendars at once, without breaks or an end; filters and settings that leave the calendar in use; a login that comes back to where someone was; people on events; and a mark where a dragged event would land.
  - [x] The phone on its side: several days beside each other, and the month beside the day's events ([log](docs/powersync-migration.md#implementation-log)). It needs no new native code, only a build that is allowed to turn. Not seen on a device yet.
  - [x] An event typed in plain words, on the phone and the web, without a language model: [the reader](packages/data/src/calendar/typed.ts) runs on the device.
  - [x] Messages, with who is there, who is writing, and notices of new ones ([log](docs/powersync-migration.md#implementation-log)). David tried it on the iPhone on 27 December and asked for it to look like Signal, on the web too. He has used that, and asked for what it lacked, all built on 28 December and not seen on a device yet: more reactions, a group's name and new people in it, voice messages, urgent messages through quiet hours, and messages that send themselves once there is a connection.
  - [x] Finance, with its deposits, withdrawals, transfers and envelopes ([log](docs/powersync-migration.md#implementation-log)). David tried it on 27 December. Built since, and not seen on a device yet: the balance after each transaction, an envelope filter, and a kid's withdrawal that waits for a parent.
  - [ ] Tell a phone of a new message while the app is closed. It comes with [9.2](#scope-9--countdowns-together), which sends in the same way. The server would send it through Apple, which needs a push key from the Apple developer account; the table of phones to send to is there, and nothing sends. Neither app does this today.
  - [x] More with its pages: Settings, Family Members, Routine Markers, Files, Dev Tools, Allowance Distribution, and the task series manager, review and editor ([log](docs/powersync-migration.md#implementation-log)). Not seen on a device yet. Only on the web: payday's own settings, the household's schedule and time zone, how the countdown runs, the dashboards, and the list of devices.
  - [x] Keep a phone activated when the answer to its token refresh is lost. The server cancels the old device token once the new one is used, not before it answers ([log](docs/powersync-migration.md#implementation-log)).
  - [x] Show the later dates of a repeating event on Today and on the web's dashboards. The calendar page uses the same arithmetic, which fixed three faults in it.
  - [x] Put right the arithmetic of pulling a sitting forward, in the [data layer](packages/data/src/tasks/schedule.ts). A series that kept to its plan was also called late, from the same sums. The live app still has both.
  - [x] Let a child do the next day's tasks early, where the series allows it: on the chore and on the series, once the day's own are done, on the phone and the web ([log](docs/powersync-migration.md#implementation-log)).
  - [x] Change repeating events on the web's calendar by the [shared rules](packages/data/src/calendar/series.ts) that the phone uses. Its own kept the whole count in both halves of a split series, ignored clock changes when a date was moved, lost the tags of a date moved by itself, and left later changed dates with the wrong half.
  - [x] End a repeating event on the day picked for it, whatever the time zone. The event form wrote the end as the last second of that day in UTC. Ends written before this stay as they are until someone changes how the event repeats.
  - [x] Bikram Samvat dates that stay right: the server corrects the lengths of the months from published calendars, parents are told what moved until one of them confirms, and an event can keep to a Bikram Samvat date ([how](docs/powersync-migration.md#nepali-dates-that-stay-right)).
  - **(you)** On the iPhone: open Tasks, a series and a task, hand in a response with a picture, and run a countdown, both logged in and with nobody logged in. As a child, in a series that allows working ahead, finish the day's tasks, press "Do tomorrow's tasks today" and put them back: on the chore and in Tasks, on the phone and the web. Look at Today, Chores, Tasks and the countdown on the iPad.
  - **(you)** In the phone's Calendar: scroll the month and see the two months' names and colors move on; go years back and ahead; open the filters and the settings, use the calendar behind them, and pull their handle up, down and all the way down; log in from the month and from an empty hour in the day view; put people on an event; drag an event over the month and over a day's hours and watch where it would land; change a repeating event on one date, and on that and the ones after; and look at it all on the iPad.
  - **(you)** In the phone's Calendar, once the build of December 27 is on it: turn the phone on its side, both ways, in the month and in the day view, and see that only the end with the island is left empty; pull the handle of the day's events, upright and on its side, and all the way; tap each month's name and go to a date; pull the filters' and the settings' handles; add an event by typing it, take one of its labels off, and change what it filled in; pick days and times with the keyboard up; make an event repeat until a day, then stop it from one date on. On the web: the same line of words, and change, drag and delete one date of a repeating event, and that and the ones after.
  - **(you)** Nepali dates, on staging and on the phone: read the notice about 2084 and 2085 and see what changed; as one parent leave it to the other, and as the other confirm it, with both devices open. Add an event on a Nepali date, once by picking it and once by typing "Puja every Asar 1", and change what it keeps to. Add one for the last day of a Nepali month, by typing "Rent last day of every Nepali month" and by picking such a day.
  - **(you)** In the phone's Messages and on the web: rename a group and add someone to it; hold the microphone and send a voice message, and slide away to drop one; pick a reaction from the longer list; write one in airplane mode, close the app, and see it go by itself once you are back online; send an urgent one to someone in their quiet hours. Look at Messages on the iPad, where the list is beside the conversation.
  - **(you)** In Finance, on the phone and the web: as a child, withdraw some money; as a parent, see the notice, agree to one and decline another with a reason, and see the money go back; choose one envelope in the transactions and follow its balance.
  - **(you)** In the phone's More: change the theme and the currencies; add a family member with a photo, change their color and place, set a PIN and remove them again; note a household moment; open a file, and delete one you put there; look at what everyone has earned, and pay a finished period, or put right one already paid. In the task series manager, write a short series with a day break, a subtask, a file and something to hand in, give it a person and a chore, and see it on the web; copy it and delete the copy; approve something handed in from the review, and note a late task until a day.
- [~] Browsers: the service worker caching PowerSync's files, the storage-persistence request, a plain screen for a browser that cannot run the app, Firefox and WebKit added to Playwright, and the oldest supported browsers tried once. The app must keep working for anyone it works for today.
  - Done with the slice's web client: all but the last. Left: the oldest supported browsers, tried once.
- [x] Nothing on the device is waited for: the app opens on what it holds, and a login shows its page once the first part of that person's data is in ([log](docs/powersync-migration.md#implementation-log)).
  - **(you)** On the iPad and the iPhone, in Safari: with the app open, go to it again from a bookmark or by typing its address, which used to stop at "Starting…". Log out and in on Messages, and say if it is quick enough at home and away.

### 7.8 Rehearsal and cutover

[Phase 8](docs/powersync-migration.md#phase-8--rehearsal-and-cutover), following [the cutover protocol](docs/powersync-migration.md#the-cutover-protocol).

**Done on December 28, 2026** ([log](docs/powersync-migration.md#implementation-log)). fam.dat.im runs the app on PowerSync, with staging's data, and st.dat.im stays for trying new versions. David was the only one using either, so nothing had to be frozen, and what was planned for a family in the middle of using the old app was dropped.

- [x] The readiness build, on Instant: the configuration checks, the write freeze, device check-ins and the parent's list of devices, the journal of unconfirmed writes, and on the phone both backends.
  - Built on December 26, 2026, and never deployed on InstantDB. The freeze, the check-ins and the list of devices are part of the app now. The journal and the choice of backend went with InstantDB.
- [x] Check that staging holds everything InstantDB does, and back it up every night, now that the family's data lives there.
  - Done on December 27, 2026 ([log](docs/powersync-migration.md#implementation-log)). The move copied from staging and not from InstantDB.
- [x] The whole move, rehearsed on a copy, and then made: the data, the files, the address and the nightly backup.
- [x] A restore of the nightly Postgres dump into an empty database.
  - The live app's own dump was collected on feynman, restored there into a throwaway database, and counted. Not tried: devices that hold an older local database than the restored one.
- [x] The files, from MinIO into VersityGW. All 396 are the same, byte for byte.
- [ ] **(you)** Look through what was entered on staging since October 12 and say which entries were only tests. They are in the live app until then.
- [ ] **(you)** Say when the old app's containers, its folder on the server and MinIO with `esthree.dat.im` can go. Until then they are the way back, and the old files.
- [ ] **(you)** Download a final InstantDB backup before August 31, 2027.
- [ ] **(you)** Open fam.dat.im on each of the family's devices and activate it.

### 7.9 Cleanup

[Phase 9](docs/powersync-migration.md#phase-9--cleanup).

- [x] Delete every Instant implementation in the data layer and on the server, the seam between implementations, the Instant packages, schema and permission files, the choice of backend and the `instant-auth-*` routes.
  - Done on December 28, 2026 ([log](docs/powersync-migration.md#implementation-log)). The tag `last-instantdb` marks the last commit with both. `scripts/migrate/` stays, for other people's copies.
- [x] Rewrite [CLAUDE.md](CLAUDE.md) and `AGENTS.md`, which told every agent to build on InstantDB.
- [x] Rewrite the README's setup, finish [the upgrade guide](docs/upgrade-from-instantdb.md) for other people running the app, and note the PowerSync license.
  - Done on December 28, 2026. The guide's rehearsal has been run many times. Its steps for the move itself follow what was done for fam.dat.im and what the scripts do, but nobody has followed them from start to end on a copy that is still on InstantDB.
- [ ] Update the reference documents in `docs/`. Until then each that describes the InstantDB version says so at its top.
- [x] Close what this makes moot: the hosted `choreManualStarts` deletion in [2.6](#26-checks-for-you) and the undeclared calendar attributes in [Scope 3](#scope-3--the-correctness-sweep). Both dropped on December 27, 2026.
- [ ] Ship the phone build without Instant.
  - The code is without it. `react-native-pdf` and `react-native-get-random-values` are not used by anything now and are still in the native project; take them out with the next build made in Xcode.

---

## Scope 8 — Discuss anything

[docs/discuss-anything.md](docs/discuss-anything.md) is the specification, approved by David on December 28, 2026. A message can point at a task, one day's chore, an event, a house rule or a month. What is said about a thing shows on the thing, and a conversation can be filtered down to it. A task's notes, hand-ins and feedback become one stream.

David had it wait for the move to the new app, which was made on December 28, 2026 ([7.8](#78-rehearsal-and-cutover)). It is for the web and the phone together. The phases are in order, and each can go live alone. Each has its "Pass when" list in the specification.

- [~] **[8.1 · Pointers, for tasks and today's buttons](docs/discuss-anything.md#1-pointers-for-tasks-and-todays-buttons)** The label in the chat, the thing beside the chat, going to it and back, and replies that keep the pointer. The old "Discuss this" conversations move.
  - Built December 28, 2026, on the web and the phone ([what was built](docs/discuss-anything.md#december-28-2026--phase-1-pointers)). On st.dat.im since then, and not on fam.dat.im. David's check is left.
  - **(you)** Ask about a task from your own conversation, answer from the other device, and go to the task and back.
- [~] **[8.2 · The filter](docs/discuss-anything.md#2-the-filter)** One line for each way up, "Include everything in it", and stepping through the matches.
  - Built December 28, 2026, on the web and the phone ([what was built](docs/discuss-anything.md#december-28-2026--phase-2-the-filter)). On st.dat.im since then, and not on fam.dat.im. It came with a fix to the sync service's rules, without which anyone with about 1,000 messages would have stopped getting changes.
  - **(you)** Filter a conversation on the oldest iPad, and see whether there is a wait.
- [ ] **[8.3 · A task as one stream](docs/discuss-anything.md#3-a-task-as-one-stream)** Siblings are no longer sent hand-ins, grades or feedback. Feedback becomes messages, old notes move with their dates, and Settings gets "Without logging in".
  - **(you)** Before it goes live, look over a few old tasks on a copy of the family's data. Afterward, look at a brother's or sister's task while logged in as a kid.
- [ ] **[8.4 · People come and go](docs/discuss-anything.md#4-people-come-and-go)** A row of faces over the message box: bring anyone in with everything said about it, go on without someone, or leave. Whoever comes back can be filled in on what they missed.
  - **(you)** Play the kitchen table with two others: call someone in, let someone leave, and go on without someone.
- [ ] **[8.5 · Stuck, waiting, notices, and keeping an answer](docs/discuss-anything.md#5-stuck-waiting-notices-and-keeping-an-answer)** "I'm stuck until you answer", what is waiting on you, notices of hand-ins, and the count in the navigation.
- [~] **[8.6 · Everything else](docs/discuss-anything.md#6-everything-else)** Chores, routines, the calendar, money, the dashboard's posts, history, files, and dates with their Nepali line.
  - Chores and calendar events were built on December 28, 2026, ahead of 8.3, as David asked ([what was built](docs/discuss-anything.md#december-28-2026--chores-and-calendar-events-ahead-of-the-rest-of-phase-6)). Not on either site yet. The rest is left.
  - **(you)** Start a discussion from a chore and from an event, on the computer and the iPhone, and go back to each from the message.
- [ ] **[8.7 · Later: part of a thing](docs/discuss-anything.md#7-later-part-of-a-thing)** A page of a PDF, a place in a picture, a point in a recording. Design it with David first.
- [ ] **[8.8 · Later: a message into a task or an event](docs/discuss-anything.md#8-later-a-message-into-a-task-or-an-event)** With a link back to the message. Design it with David first.

---

## Scope 9 — Countdowns together

[docs/countdowns-together.md](docs/countdowns-together.md) is the specification, agreed with David on December 28, 2026. It builds on [Scope 2](#scope-2--the-countdown-redesign). The clock starts when someone presses Start, and nothing on the page counts how late they are. Most runs are one person with their own chores or a routine, on their own device, and 9.1 and 9.2 are about that. A run can also be for a few people or everyone, on all their devices, and on the TV when someone turns that on. A family's usual way is everyone on the same job, then on to the next one together.

The stages are in order, with what hurts today first, and each can go live alone. Each has its "Pass when" list in the specification.

- [ ] **[9.1 · Fix what hurts](docs/countdowns-together.md#1-fix-what-hurts)** For one person: a fresh clock at Start, Run that starts its routine, picking a step or putting it off, a calm end, quiet "Late" badges, and real times saved from then on. Then starting any one chore, chores that fit the time there is, a quick job for yourself with XP if a parent gives it some, and a small bar with the time left on every other page.
- [ ] **[9.2 · Push toward on time](docs/countdowns-together.md#2-push-toward-on-time)** "Start by" times, one reminder before the start on a phone whose app is closed, on-time stars, and a weekly goal with slack. A routine gets a time of its own and a short version.
  - **(you)** Find the Apple key's ID and check that it allows Sandbox. Turn on Push Notifications for the app in the Apple developer account, and put the key on the server.
- [ ] **[9.3 · Run things together](docs/countdowns-together.md#3-run-things-together)** The four ways to share the work, quick jobs for others, Siri, routines that remember how they are run, and lending a hand. It replaces the run stored for each person and day.
- [ ] **[9.4 · The TV](docs/countdowns-together.md#4-the-tv)** A bare test on the real TV first. Then the ring over the middle half of the screen, names beside it, the remote, and the helper at home that opens it.
  - **(you)** A few minutes with the TV for the test, and pairing the helper.
- [ ] **[9.5 · Music](docs/countdowns-together.md#5-music)** Playlists from Jellyfin, a starting song, and a last song that ends at zero.
  - **(you)** Make a playlist or two in Jellyfin.
- [ ] **[9.6 · Races](docs/countdowns-together.md#6-races)** Numbers entered once at the end, the ring making way for the names, more rounds of any length, bests and a leaderboard.
- [ ] **[9.7 · It learns](docs/countdowns-together.md#7-it-learns)** Better lengths, reminders and set times, suggested from how long things really take. A parent says yes to each.
- [ ] **[9.8 · Further out](docs/countdowns-together.md#8-further-out)** The lock screen, guessing first, what stars are worth, music in every room, photos and a voice. Design each with David first.

---

## Decided against

Recorded so these are not reopened by accident.

- **Auto-completing a chore when its timer reaches zero.** It writes a real completion with `allowanceAwarded: false` — the shape allowance distribution pays out on — so a chore nobody did would earn XP and real money on a timer ([countdown decision 8](docs/countdown-redesign.md#decisions)).
- **Splitting a chore around another chore.** The collision split/resume machinery goes; an overlap becomes a forecast instead ([countdown spec](docs/countdown-redesign.md#removed)).
- **Scaled-integer money, for this deployment.** Four existing ledger rows store sub-cent amounts, and coercing them would silently rewrite a real event. A future version must dual-write, backfill with an approved per-unit rounding policy, and verify ledger parity before switching reads ([finance audit §5](docs/audit-2026-07-finance-allowance.md)).
- **Destructive history or message rollups.** History is the immutable family audit trail and removed messages stay soft-deleted; growth is bounded at read boundaries instead ([remaining-areas audit §5–6](docs/audit-2026-07-remaining-areas.md)).
- **Materializing every historical chore assignment.** An undistributed allowance period is recalculated against the current schedule; a completion keeps its durable `completedBy`; a distributed period is immutable ledger ([chores audit §1.3](docs/audit-2026-07-chores.md)).
- **A compatibility layer, or another sync engine, for the move off Instant.** A layer imitating Instant's API on PowerSync would have left the app permanently shaped by a database it no longer uses; David ruled it out on 12 October 2026. Zero has no offline writes, Convex no offline sync, Electric leaves the write path to be assembled, and Pylon is one person's project, months old ([alternatives considered](docs/powersync-migration.md#alternatives-considered)).
- **Horizontal replicas of the Next app**, until distributed concurrency control exists. Money serialization currently assumes one instance ([finance audit §1.1](docs/audit-2026-07-finance-allowance.md)).
