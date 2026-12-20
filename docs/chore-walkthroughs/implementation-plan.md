# Chores and allowance implementation plan

[Roadmap](../../roadmap.md#next-up) · [Baseline and evidence](README.md) · [Chicago](01-chicago.md) · [Bristol](02-bristol.md) · [Kathmandu](03-kathmandu.md)

This is the next work in Scope 7.7. All items are planned. Follow the checklist in the roadmap. Each numbered section gives an implementation sequence and a test for completion. Finish the fixes before starting the new household walkthroughs.

## Decisions

- **PowerSync only.** Change the migrated web surfaces, their data layer and Postgres services. Keep the old app frozen. Where both versions import a UI component or date helper, create a PowerSync-specific implementation or adapter under the migrated tree. Do not change legacy behavior. Carry the tested behavior into the phone migration when those screens are ported.
- **David chose a household payday with individual overrides.** Replace existing personal allowance schedules with the family default. Keep each person's amount, unit, envelopes, transactions and balances. Chore recurrence is independent. Adding a child without a base does not create a base allowance.
- **David chose confirmed early credit.** A child can mark future work after explicit confirmation. Credit belongs to the due day. Keep proxy checkoffs, parent backfill and child read-only access to past days.
- **David chose temporary exclusion with an advancing rotation.** Pass the turn to the next available participant, then continue from the person who took it.
- **David chose household payday for fixed rewards without a base.** Show earnings when recorded. Parents authorize actual deposits. No automatic money movement.

### How payday works

Today the [member form](../../components/sync/money/MemberAllowanceDetail.tsx) sets each person's recurrence and delay. [Distribution](../../app/sync/allowance-distribution/page.tsx) skips anyone missing a positive base or schedule. A weekly Monday boundary starts a Monday–Sunday earning period. Delay 0 means eligible Sunday and delay 1 means Monday. A parent still has to pay.

The proposed default is **review every Monday for the seven family days through Sunday**. Show the actual dates before saving. A Sunday reward is pending immediately and ready Monday. A job due Monday that was marked on Sunday goes into the next period. A child with an individual schedule gets their own review date. A child without a base uses household payday for fixed rewards. If a parent misses payday, all unpaid work remains visible.

Three reference points informed the design. [BusyKid](https://busykid.com/blog/faq/approving-payday-in-the-busykid-app/) groups chores for Friday parent approval. [Greenlight](https://help.greenlight.com/hc/en-us/articles/4449514816155-When-will-my-child-s-allowance-pay-out) offers weekly, fortnightly and monthly child schedules. [GoHenry](https://www.gohenry.com/uk/kids-debit-card/) separates weekly pocket money from individually paid tasks and offers parental review. A household default keeps the weekly review together while preserving flexibility for an older child.

## 1. First parent

**Chicago 3 · Blocks an empty installation.** Start with [PowerSyncApp](../../components/sync/PowerSyncApp.tsx), [installation](../../lib/server/installation.ts), [sign-in](../../lib/server/sign-in.ts) and the migrated Settings gate.

1. On a fresh PowerSync install, expose setup status from the server. A loading or empty local SQLite roster is insufficient evidence. Offer “Create first parent” after device activation. Require separate owner proof, proposed as a one-use setup code issued by the local deployment tool. Provide clear instructions to the installer. Keep the code out of browser bundles, sync streams and URLs.
2. Create the parent online in one Postgres transaction. Lock the installation, verify setup is open, writes are enabled, the roster is empty and the proof is valid. Validate name and PIN, reuse server PIN hashing and initial envelope creation, record setup completion and consume the code. Sign in through the usual session flow. Never reopen setup after deleting the last member or importing a household. Treat an existing household with no parent as recovery.
3. Land on family setup with Add Member and a route to Chores. Keep ordinary parent gates intact.

**Pass when** a browser starting with zero profiles can activate, create a parent, add a child, make a chore, refresh and sign back in. Two competing setup submissions leave exactly one parent and one default envelope. Test offline, stale local roster, already initialized, bad code, frozen writes and an existing imported family. Remove the first-parent SQL shortcut from the new full runs.

## 2. Dates and recurrence

**Chicago 1–2, Kathmandu 5 · Work can be invisible yet reduce pay.** Depends only on the household settings convention. Add failing cases before touching recurrence.

1. Use the [PowerSync schedule](../../packages/data/src/chores/schedule.ts) for assignment, occurrence and display. The current [list](../../components/sync/chores/ChoreList.tsx) applies a second occurrence check through a local formatter after the board has computed assignments. Remove that second decision. Carry date-only keys through selection, previews, detail, dashboard, history and allowance. Use UTC calendar arithmetic for date keys and format them without a local midnight conversion. Keep actual checkoff times as instants.
2. Compute “today” from the household day boundary and zone. Proposed setting is a parent-confirmed IANA zone, initially suggested by the browser. Reuse it on the server, refresh at the boundary and on resume, preserve an explicitly browsed date. Test a device in another zone. Use a PowerSync carousel that advances one civil day even through daylight saving.
3. In the [chore form](../../components/sync/chores/DetailedChoreForm.tsx), follow a changed start date while the weekly weekday is implicit. Preserve explicit custom weekdays and existing edited rules. Show the next two occurrences and warn about an unexpected first occurrence before save. Do not guess the intention behind saved Monday rules.
4. Compare eligibility as family dates. Derive the full current and next periods from recurrence boundaries, including monthly schedules, without a fixed seven-day lookahead. Show the actual review date during any delay. Use the same period keys for preview, posting and history.

**Pass when** Nov 1, 2026 appears exactly once in Chicago, Nov 2 shows all five assignments on day one, and the van created Monday for Saturday appears Nov 7 and 14 only. Repeat across spring and autumn clock changes, London and Kathmandu, UTC, midnight and the household boundary. Compare list, dashboard, saved due date, denominator, displayed period and transaction description. Delay 0 permits Sunday in all zones. Delay 1 permits Monday in all zones.

## 3. Settlement and corrections

**Bristol 1–2, Kathmandu 1 · Money must reconcile before changing schedules.** Build on [allowance calculations](../../packages/data/src/chores/allowance.ts), [board reads](../../packages/data/src/chores/allowance-board.ts), [marking](../../packages/data/src/chores/marking.ts) and [server finance](../../lib/server/finance.ts). Use the day keys from 2.

1. Add an immutable record of what each settled period covered. Store member, inclusive dates, unit, schedule and calculation inputs, denominator, credited work, fixed items, parent adjustments, outcome and ledger references. Preserve a skipped outcome separately from money paid. A boolean on a completion cannot distinguish these. Keep the existing distribution key for original payments. Lock coverage for a rewarded job and due day across changes of winner. A new beneficiary after payout needs an explicit reversal and correction. Use separate unique correction requests tied to the settled version, and unique reward coverage per winning chore occurrence, including its beneficiary and completion reference.
2. Have the server recheck eligibility, winning claims, versions and amounts under locks in a single transaction with balances, ledger, history and coverage. Reject a stale preview with a refresh action. Preserve original ledger rows. Parent-approved edits and skips must survive retries. Limit settlement state changes to the finance service, including Skip. Retain queued offline checkoffs and require a connection for settlements. Derive each ledger description from that transaction's actual dates after filtering out in-progress or previously processed periods.
3. Review late, reopened or reassigned work against settled inputs. Show original paid, revised full entitlement, prior corrections and outstanding difference by unit. Round the full entitlement once at the unit's precision before subtracting payments. Preserve explicit parent overrides and ask for review when ambiguous. Require confirmation for a debit, respect insufficient funds and never withdraw automatically. Keep a skipped period closed unless deliberately revisited. Show “Edited” only for a real user change.
4. Link a reward to the ledger through the reward action, including when a parent records that it was already paid. Keep unrelated manual deposits independent. For older payments, use reliable distribution keys and history. When a manual deposit or an old paid flag has no unambiguous link, offer explicit reconciliation with evidence before paying again. Never infer settlement from matching free text alone.

**Pass when** Theo's £6.38 including the £2 bonus becomes £7.00 through one £0.62 adjustment. Reload, retry from a second parent and pay the following £4.38 without a stale offer. Nov 2–8 deposits say Nov 8 even when Nov 9–15 is visible. Exercise an edited amount, zero payout, Skip, negative correction, two currencies, duplicate offline claims, rollback on failure and repeated submissions. No branch should silently discard a correction or pay a previously covered reward.

## 4. Family payday and fixed rewards

**Kathmandu 1, 5–6, Bristol 5 · Depends on 2–3.** Replace repeated per-child setup in [Money](../../components/sync/money/MemberAllowanceDetail.tsx) with a household schedule and an optional override.

1. In Settings, let parents choose the earning cycle, anchor and review delay once. Show “Work covered” and “Ready to pay” for two concrete cycles. Offer weekly Monday review as the initial suggestion. Preserve supported recurrence options for individual schedules. Show “Uses family payday” on member cards, with an override and reset. Keep base amount and currency personal. Support “Rewards only” with no nominal base or personal rule.
2. Store the household schedule with an effective date and version. Replace existing member schedules with inheritance, including their former delay. Preview the transition before applying it. Partition work by due date, keep settled periods locked and list every outstanding item exactly once. For a partially overlapping cycle, show the proposed first period and amount for parent review. Require explicit resolution of ambiguous gaps or overlaps. Preserve amounts, units and transaction history. Test interrupted migration, rerun and a subsequent change of payday. No schedule migration runs during planning.
3. Separate fixed earnings from the base configuration check. Queue each winning fixed completion in its own currency and expose its payment date immediately, including for a child with no weighted jobs. Use the household date for rewards-only children. For a child on a base schedule, include the reward once in that cycle. A later base or schedule change must respect coverage. Show the fixed amount and unit on the board, claim result and detail instead of a misleading lone “0 XP”. Preserve the first winner and explain a lost claim.
4. Show the household review queue with eligible, pending, already paid and needs-review amounts. A missed payday stays due. No silent payouts from opening a page or changing a simulated date.

**Pass when** under the proposed Monday default, Ria's Nov 8 reward shows NPR 20 pending, ready Nov 9 and paid once through Distribution. After adding a backdated NPR 35 base, only NPR 35 more is due for week one. The resulting balance is NPR 55. Check the already-paid manual path too. Arun's NPR 40 remains included exactly once. Verify an override changes only the selected child, clearing it restores inheritance, and ten profiles require only one shared schedule.

## 5. Shared devices and names

**Chicago 4, Kathmandu 2–3 and 6 · High priority.** Start with the [session provider](../../components/sync/session.tsx), [board](../../components/sync/chores/ChoresTracker.tsx), [personal dashboard](../../components/sync/dashboard/PersonalDashboard.tsx) and [completion writes](../../packages/data/src/powersync/chores.ts).

1. Reproduce the handoff by delaying roster reads while chores arrive. Instrument the error boundary in tests to locate the null split. The missing avatar name is a hypothesis. Bind reads, filters and commands to the active session. Suppress stale responses, hide the last person's data during handoff and suspend writes until the new roster and session agree. Use a safe placeholder for unresolved names. Preserve unsent writes under the original recorder.
2. Default signed-in children to their own day on Home and Chores. Keep signed-out family view and parent oversight. Clearly distinguish “Signed in as” from “Viewing”. Provide an obvious Family switch for helpers. A dashboard job opens the correct person, date and row with a visible checkoff path. Hide parent-only add, edit and delete controls for children.
3. Give each avatar visible first-name text, disambiguate duplicate names, and include full person, job and status in the accessible name. Wrap without overlapping rings. Fix horizontal overflow at 375 and 390 px and check portrait tablet at 820 px. Preserve initials and photos as supporting cues.
4. On a proxy tap, retain the assignee as completed_by and the signed-in person as marked_by. Show “Recorded for Arun · Undo” and both names in detail and history. Undo must target the original record and version, expire across a user change and avoid reversing a newer edit. Reconcile changes to paid work through 3.

**Pass when** Asha can identify both A buttons, correct the wrong one and see the right credit on Arun's phone. Nima can record for Nila on purpose. Switch among Nima, Nila and Ravi during delayed reads, offline recovery and outstanding uploads. Assert the active member, visible data, recorder, retained writes and zero uncaught errors on every switch. Check keyboard, touch, accessible names and document width.

## 6. Early completion

**Kathmandu 4 · Depends on 2 and 5.** Keep the calendar useful for planning. Apply the same confirmation to list, dashboard, routine, countdown and any other migrated completion entry point that can target a future date.

1. On a future tap, show the job, recipient, due date, recorder if different and which allowance period gets the credit. Use “Mark early for Monday, Nov 16” and “Cancel”. Dismissal writes nothing. Revalidate recipient, assignment, day and session before committing. Handle unavailable or already claimed jobs explicitly.
2. Save the actual completion instant and original due date, with the early confirmation in history. Keep future credit out of today's earnings. Use the common mutation path so a second surface cannot bypass confirmation. Respect offline sync, claim conflicts and parent-only backfill. This is an intentional early checkoff, independent of task-series pull-forward.

**Pass when** Nila cancels on Sunday and no Monday row appears, then confirms and exactly one Monday record contributes NPR 10 to the next week's preview. Reopening reverses it. Check sibling entry, switching profiles mid-dialog, queued upload, ordinary same-day one-tap completion and a read-only past date.

## 7. Time off and advancing rotations

**Bristol 3 · Member availability differs from pausing an entire chore.** Use 2 for dates and 3 for financial changes. Keep existing whole-chore pauses and their exdates. Scope 4's extra occurrence work stays separate.

1. Offer “Time off” from the person and chore. Pick one or more jobs, first day off and return date. The first day is excluded, the return date is eligible. Show affected dates, replacements, subsequent turns and allowance impact before saving. Let a parent shorten, extend or cancel without disturbing unrelated entries.
2. Store parent-managed exclusion intervals per member and chore, grouped for one edit. Resolve overlapping intervals as a union. A personal exclusion removes that member's obligation and denominator only. Keep other individual and joint participants, remove unavailable claimants from optional work, and preserve already credited work for explicit review.
3. In the [schedule engine](../../packages/data/src/chores/schedule.ts), walk scheduled turns from the rotation anchor. Starting at the cursor, skip unavailable people, assign the first available person and move the cursor to the person after the actual recipient. A returning member rejoins in order without a make-up turn. When nobody is available, flag the uncovered job for a parent, charge nobody and hold the cursor. Respect pauses and skipped occurrences. For weekly and monthly rotations, keep the normal holder for the block unless unavailable, then pass the remaining block to the next available person and advance from that substitute. Show this behavior in the preview.
4. Use the same resolved assignments for previews, day list, calendar, dashboard, routines, countdown, XP and pay. Include availability revisions in cache keys and invalidate later affected turns. Recompute from the anchor or a valid checkpoint so opening a short date range gives the same answer. Review conflicts with existing marks and settled periods before retrospective changes.

**Pass when** Iris is excused Nov 6–8 across multiple jobs and returns Nov 9. Her original dishwasher and towels still yield 9/9. For A → B → C daily, with B away on turns 2 and 3, expect A, C, A, B, C. Verify the substitute gets the weight and the absent child owes nothing. Test consecutive absences, everyone out, mid-block departure and return, cancellation, partial overlaps, existing pause, refresh, two devices and payout reconciliation.

## 8. Parent workload and joint chores

**Chicago 5, Bristol 4–5, Kathmandu 6 · Finish after the preceding rules are stable.**

1. Show a compact family review for today's pending, missed and completed jobs. Distinguish untouched from explicitly marked not done. In a joint row show names, partner and remaining participants. Let a parent select the remaining participants and confirm once. Write separate attributed completions and full per-person credit, skipping anyone already done or excused. Never apply group completion to a first-winner job.
2. In Distribution, show due children, corrections, fixed rewards and a total per currency first. Collapse unconfigured or empty profiles. Let the parent review several recipients, edit individual amounts and confirm the selected payments. Reuse the settlement service with explicit per-recipient outcomes. On a partial failure, retry only the unpaid items. Keep one-person payment available.
3. Keep feedback inline or outside the next action's hit area. Preserve focus and scroll position as rows settle. The success message should never block the next payment.

**Pass when** one parent records both towel helpers without doubling Iris's existing credit. Five eligible children in a ten-person family can be reviewed together and paid once each. Test rapid consecutive single payments with notifications visible, a stale preview, one failed recipient and a retry. Confirm the final balances on another device.

## Delivery and checks

- Ship a focused commit per finished change and its tests. Update the roadmap and add evidence to the log below. The steps above describe order of work. Avoid one combined migration or commit.
- For each schema change, add a forward SQL migration, update database types, publication and [sync configuration](../../powersync/sync-config.yaml) where needed, [device schema](../../packages/data/src/powersync/schema.ts) and [write rules](../../packages/data/src/policy/tables.ts). Keep owner proof server-only. Check parent and child access at the [upload route](../../lib/server/upload.ts) and server finance boundary. Test existing and fresh installations, stale clients, retries, and recovery before enabling new writes. Retain historical ledger precision. Rehearse upgrades on a disposable copy, verify row counts and sums, and keep schedule conversion reversible until the first new payout. After that point, correct forward with linked entries rather than restoring stale balances.
- Extend unit tests in test/unit/packages, component tests for the migrated screens, and [data](../../test/integration/data) and [server](../../test/integration/server) integration tests. Run the PowerSync boundary, database and sync configuration contracts in [test/contracts](../../test/contracts). Run npx tsc --noEmit and focused Vitest tests per change. Use npm run test:sync:live for sync changes and npm run test:sync:e2e for the production browser build on the disposable stack. Keep time overrides test-only. Browser and server must agree on the simulated household date.
- Add targeted cases to [chore-day](../../e2e-sync/chore-day.spec.ts), [allowance](../../e2e-sync/allowance.spec.ts) and dashboard tests as each fix lands. These regression checks are distinct from the fresh full walkthroughs.

## 9. New walkthroughs after all fixes

Start only when 1–8 have passed. Use isolated PowerSync households, the real setup path, separate browser contexts, touch sizes and the same fortnight and local time zones. Drive every checkoff, switch and payment through the UI. Use read-only database checks for evidence. Use the household default with a one-day delay for Bristol. For Chicago and Kathmandu configure a zero-day delay to repeat the original conditions. Also verify the Monday default separately. Preserve the baseline reports and add three new reports with before/after screenshots, daily exceptions, actor and recipient CSVs, expected and actual ledger entries and unresolved issues.

| Run | Required comparison |
| --- | --- |
| [Chicago](01-chicago.md) | All five Monday checkoffs are available. Keeping the same misses, week one before bonuses pays $13.07, $6.46 and $3.25. Claim both Saturday van jobs and account for $3 each separately. No missing date or blocked payment button. |
| [Bristol](02-bristol.md) | Repeat the offline check, planned absence and post-payment cat correction. Confirm £18.67 and £11.38 without a manual deposit. Add a separate multi-job absence and substitute-rotation case so the comparison remains interpretable. |
| [Kathmandu](03-kathmandu.md) | Repeat ten profiles, assisted taps, duplicate initials and tablet handoffs. Expect NPR 2,012.73 through scheduled payouts including Ria's NPR 20, with no workaround. Repeat backdated allowance and early-credit probes separately. |

Also run a delay-zero comparison across the three zones, a schedule override and a missed payday. Record any deliberate scenario changes. Do not count a modeled physical task as a saved checkoff. Reconcile every currency and inspect write refusals before disposing of each database.

## Implementation log

No fixes or repeat runs have started. Add dated results here as each roadmap item lands.
