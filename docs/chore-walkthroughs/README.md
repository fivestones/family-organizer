# Chores and allowance on PowerSync

*This is the baseline. The three households ran again from empty installations on 21 December 2026, after fixes 7.7C.1–8. See [the comparison](repeat/README.md).*

**The migrated web app can run a household once the first parent exists. I would fix date handling and payment corrections before relying on it to decide what children earned.** All three households completed two weekly cycles. A missing Monday reduced pay, a late correction kept coming back, and a one-off reward could disappear and later be paid twice.

| Report | Family | Done | Recorded by someone else | Deposits | Combined Savings |
|---|---|---:|---:|---:|---:|
| [Chicago](01-chicago.md) | Two parents, children aged 14, 10 and 6 | 60 | 24 | 6 | USD 42.26 |
| [Bristol](02-bristol.md) | One parent, children aged 13 and 8, one moving between homes | 38 | 3 | 5 | GBP 30.05 |
| [Kathmandu](03-kathmandu.md) | Two parents, eight children ages 1–15 | 163 | 67 | 11 | NPR 2,012.73 |

**94 of 261 checkoffs were recorded for someone else.** A rule allowing children to tap only their own avatar would break a useful practice in these households. Show the signed-in child first, give each button a name, and make it easy to record for someone else with a visible confirmation and undo.

[Implementation plan and decisions](implementation-plan.md) · [Roadmap queue](../../roadmap.md#next-up)

## Fix order and acceptance checks

| Priority | Test before shipping | Where to start |
|---|---|---|
| 1. First parent | Activate an empty installation. A verified owner can create the first parent without direct database access. | [Settings gate](../../components/sync/SettingsPage.tsx), [parent access](../../components/sync/ParentOnly.tsx) |
| 2. One consistent day | In Chicago, London and Kathmandu, a Monday daily job is visible on its first day, a Saturday weekly job appears on Saturday, and dashboard, list, payout and history agree across a clock change. Zero delay has the same local meaning. | [Day list](../../components/sync/chores/ChoreList.tsx), [local date formatting](../../lib/chore-schedule.ts), [PowerSync schedule](../../packages/data/src/chores/schedule.ts), [form](../../components/sync/chores/DetailedChoreForm.tsx) |
| 3. Reconcile money | A late completion changes £6.38 to £7.00 by £0.62 exactly once. A fixed reward without a base can be paid once, even if the base is configured later. Descriptions use only the paid period. | [Distribution](../../app/sync/allowance-distribution/page.tsx), [period calculations](../../packages/data/src/chores/allowance.ts) |
| 4. Shared screens | Switch during sync with duplicate initials. No crash, the active person is clear, and a mistaken tap can be reversed. Children need an explicit path for work done early. | [Board](../../components/sync/chores/ChoresTracker.tsx), [avatar buttons](../../components/ui/ToggleableAvatar.tsx) |
| 5. Parent workload | Review all children due, see today's misses and outstanding rewards, then pay each without a notification blocking the next button. Test an absence involving multiple jobs. | [Distribution](../../app/sync/allowance-distribution/page.tsx), [schedule actions](../../components/ChoreScheduleActions.tsx) |

## How the walkthroughs ran

- **Scope.** Local production web build from the PowerSync migration at checkout `ae22c35`. The repository's [browser-test server](../../scripts/powersync/e2e-server.mjs) ran with PowerSync, temporary PostgreSQL and local storage. No staging, personal household or InstantDB data was used. No app behavior was changed.
- **Starting state.** The first device used Activate. The blank dashboard requested a family member and the parent-only Settings picker was empty. Each run therefore began with one test parent provisioned directly in the otherwise empty database. Additional browser contexts used the project's test activation cookie. All other profiles, chore definitions, allowance settings, checkoffs, corrections and deposits used app controls. The database and browser contexts were reset between families.
- **Time and devices.** Playwright drove Chromium with separate browser contexts and simulated local dates for November 2–15, 2026. Two weeks covered both turns of the alternating household and two paydays. Settlement and targeted probes extended through the 17th. Phone and tablet refer to touch-enabled browser sizes, not the native app or physical devices. Browser clocks advanced between days. Server timestamps in History reflect the actual test run, so use the due dates and period descriptions when comparing records.
- **Evidence.** Each report links screenshots and two CSVs derived from test Postgres. In the marks file, `who` is the credited person and `actor` is the recording profile, falling back to the credited person on self-checks. `paid` is the app's allowance flag. Skip also sets it, so check the ledger to establish whether money moved. Totals include 20 allowance transactions and two manual deposits, exclude zero-value envelope creation and exclude the separate Kathmandu follow-up probes. All 261 final marks were unique by job, person and day. Ledger amounts reconciled to each funded envelope at two decimals. No write refusals were recorded at settlement.
- **Limits.** Household routines, completed physical work, misses and reasons are modeled. UI outcomes, synced records and balances were observed. These runs cover specific journeys, not a statistical usability study, native-device test or general reliability guarantee. Early work and proxy credit may be intentional family policies. The reports flag where the interface makes those choices difficult to see.
