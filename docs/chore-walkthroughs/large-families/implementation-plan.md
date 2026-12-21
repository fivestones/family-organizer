# Large-family fixes · implementation plan

[Roadmap](../../../roadmap.md#next-up) · [The three runs compared](README.md) · [Kesslers](ohio-homestead/report.md) · [Hayes–Tran](nsw-blended/report.md) · [Brennans](lancashire-home-ed/report.md) · [The earlier plan, 7.7C](../implementation-plan.md)

The three large-family walkthroughs found problems the small households of 7.7C never met. This plan fixes them in the migrated app. Follow the 7.7D checklist in the roadmap. Each numbered section gives the order of work and the check that says it is done. Section 10 runs the three families again once the rest has passed.

Each section starts with what the runs measured, linked to the report. A step that depends on an inference, a threshold for example, says so.

## Decisions

David made these on 21 December 2026, after reading the three reports.

- **PowerSync only, as in 7.7C.** Change the migrated screens, the data layer and the Postgres services. The old app stays frozen. Where a migrated screen still imports a shared component (`components/allowance/*`, `components/CurrencySelector.tsx`, `components/ChoreScheduleActions.tsx`, `lib/chore-schedule.ts`), give the migrated tree its own copy and change that one.
- **Edits apply from a date.** Editing who is on a job, its days, its weight, its reward or its rotation applies from a date: today by default, earlier if the parent chooses. Days before that stay as they were shown and paid. A new title, description or time of day applies to every day.
- **Time off covers only the days off.** A stand-in does the absent person's turns on those days. Afterwards the rota runs exactly as if nobody had been away. A parent can switch on "owe the turns back" for a time off. The person who was away then takes the stand-in's next turns. This replaces the advancing rotation David chose for [7.7C.7](../implementation-plan.md#7-time-off-and-advancing-rotations).
- **The parent picks a stand-in.** For each job in a time off, the dialog offers anyone in the family, or "Nobody, skip it". A rota defaults to the next person on it.
- **A change of allowance part-way through a period is paid pro rata by days.**
- **Time off can repeat.** "Away every other week from Friday" covers all of a person's jobs and routine steps, including jobs added later.
- **This queue comes first in Next up**, before the remaining 7.7 migration work.
- **Waiting for David: the shared screen** ([section 9](#9-the-shared-kitchen-screen)). David proposed a quick switch that only lets a person tick, with a full sign-in, and their PIN if they have one, for anything more. He ruled out ticking with nobody named, because a tick for a brother or sister must say who made it. Section 9 is a design worked out from that. He has not seen its mockup yet: the file opened for him as code. He said "use your picks" to six questions before seeing it, so those answers are still open.

Decided while planning. These are easy to change if David disagrees:

- **"Not today" is a parent action on the day list** (section 8). A household calendar of school holidays, used by jobs marked "school days only", goes to the [idea backlog](../../organized-aspirational-features.md#chores-scheduling-and-chore-views).
- **Copying a job and a Family view grouped by person are in scope** (sections 3 and 4). Both answer measured setup and day-list costs.
- **A payday split rule** ("10% to Give, 30% to Save") and **dusk and dawn windows** go to the idea backlog. Each came from one family, as an inference, not a measured cost.
- **A main currency in Settings** (section 1). The money forms need one family default, and nothing stores one today.
- **A device is a shared screen when a parent says so,** once, on that device (section 9, step 2, which is still waiting for David). A full sign-in there is short and returns to the kitchen view. A personal phone keeps today's behaviour.

## 1. Money in the family's currency

**All three families · plain defects.**

- Every one of the Brennans' 16 deposits opened in US dollars.
- The Hayes–Tran reward picker had no AUD ("No unit found").
- The Kesslers picked a currency on every withdrawal, though they only ever had dollars.
- Once Granny's euros arrived, 8 of 8 Spend-to-Save moves asked for a currency.
- Jack's $13.63 was stored as 13.629999999999999, which stopped him withdrawing the whole of his Spend envelope.
- The payday page shows a "Simulated Date" control (Kesslers, and the Brennans on a phone).

Start with [MemberAllowanceDetail](../../../components/sync/money/MemberAllowanceDetail.tsx), the shared `TransferFundsForm`, `WithdrawForm` and `CombinedBalanceDisplay` under `components/allowance/`, the shared [CurrencySelector](../../../components/CurrencySelector.tsx), the [payday page](../../../app/sync/allowance-distribution/page.tsx) and the [finance service](../../../lib/server/finance.ts).

1. **Main currency.** Add "Main currency" to Settings, beside the enabled currencies. On a household's first save, suggest it from the device locale: en-GB gives GBP, en-AU gives AUD. Every money form starts from it:
   - The deposit form, which today starts from a hard-coded `'USD'` (MemberAllowanceDetail.tsx:111).
   - The reward currency picker, which should list the main currency and the enabled currencies, so AUD is always offered.
   - A savings goal's currency.
2. **No question with only one answer.** When the envelope holds one currency, a withdrawal or transfer uses it without asking. When it holds several, it starts on the main currency if the envelope holds any, and asks otherwise. Copy the three forms into `components/sync/money/` and change the copies.
3. **Deposit into an envelope.** Add "Into" to the deposit form, starting on the default envelope. The Brennans' clothes money then takes one step, not a deposit plus a transfer: six deposits and six transfers over two months.
4. **Say why a button is disabled.** Put a line under each disabled money button, such as "Choose a currency" or "Spend has no GBP". A form opened just after this device made a deposit says "Waiting for the new balance" until the balance arrives, instead of "No funds available". The Brennans' first clothes transfer met a blank disabled Confirm.
5. **Amounts as money.** Show rewards as "£4", through the unit definitions, not "GBP 4" ([ChoreList.tsx:963](../../../components/sync/chores/ChoreList.tsx)). List balances with the main currency first, then the rest alphabetically. The sidebar order varied from child to child.
6. **"Combined" means combined.** First, find out why Lucy's card read "Combined, in GBP: £9.47, €10.00". Either a typed EUR was saved as a non-monetary unit, or the test stack had no exchange rates (it had no internet). Then:
   - Treat a typed three-letter ISO code as money.
   - Show the combined line only when every balance converts.
   - Otherwise show each balance under "Balance", with "No exchange rate for EUR yet".
7. **Balances to the unit's precision.** Round every balance write to the unit's precision, as the settlement paths already do. Deposits, withdrawals and transfers do not (finance.ts:335, 380–381, 432). A migration rounds existing `envelope_balances` rows and logs each change, expected to be under a millionth.
8. **No debugging controls for parents.** Show the "Simulated Date" control (page.tsx:540) only when the time machine is enabled.

**Pass when:**
- A new household in en-GB, en-AU and en-US sees its own currency first in every money form, and AUD appears in the reward picker.
- A one-currency withdrawal needs no currency pick.
- A Spend envelope holding GBP and EUR moves GBP to Save without a pick.
- Clothes money is deposited straight into Clothes.
- $13.63 deposited, then withdrawn whole, leaves exactly 0.
- The payday page has no Simulated Date at 390 and 1280 px.
- No screen shows two currencies under "Combined".
- Test offline and two devices for the waiting state.

## 2. Pay changes part-way through a period

**Brennans · Lucy's raise.** Lucy went from £12 to £14 a month from 10 April. All of April was paid at £14: £11.84 for 208 of 246 weight. The base comes from the terms in force on the period's last day: `versionOn(terms, piece.end)` in [payday.ts](../../../packages/data/src/chores/payday.ts):234, and again in [allowance-board.ts](../../../packages/data/src/chores/allowance-board.ts):313 and 322.

1. A period's base is the sum, over each terms version in force during it, of amount × days in force ÷ days in a whole cycle. Partial periods already scale by `cycleFraction`. Split that fraction by version. A change of unit part-way through gives a base in two units. The settlement's entitlement is already per unit.
2. Store the split. Replace the settlement's `terms_id` and `cycle_fraction` with `base_parts` (terms id, first and last day, amount, unit, fraction), with a forward migration that turns each existing row into one part. Update the device schema, sync configuration, write rules and mapping.
3. Under "Chore share", payday and the member's page show "9 days at £12.00 · 21 days at £14.00". When a new version's date falls inside the current period, the terms form shows the effect.
4. A version dated into a settled period produces one correction through the existing path. Its label is "Allowance changed from Sat 10 Apr", not "Review time off".

**Pass when:**
- Lucy's April base is £13.40, and she is paid £11.33 for 208 of 246 weight.
- A change dated on a period's first day pays as today.
- A change dated into a paid period offers one correction, and a retry or second device does not offer it twice.
- Repeat for weekly, fortnightly and monthly paydays, a rewards-only child gaining a base mid-period, a base removed mid-period, and a change of unit.

## 3. The chore form and the lists of chores

**All three families · setup and edits.**

- A week's pause set in New York skipped each day one day early, so piano appeared on both ends of spring break (Kesslers).
- The first-due warning fired 11 times for the Hayes–Tran family and was useful twice.
- An every-2-weeks job reopened with its days hidden (Hayes–Tran).
- "Starts later" hid new jobs from a search (Hayes–Tran).
- "Cook tea" appeared four times and "Tidy the front room for the midwife" three times, with nothing to tell them apart (Brennans).
- The routine editor put a parent on every step in all three families. Its "who" group only appears after the first step (Brennans).
- Setting up took 13 to 15 form actions a job. Seven of the Kesslers' 65 jobs were near copies of another.

1. **Pause dates in family days.** The shared [lib/chore-schedule.ts](../../../lib/chore-schedule.ts):384 turns `resumeOn − 1 day` into a date with date-fns `format`, which uses the device's own time zone. West of UTC, the UTC midnight it formats falls on the day before. Write the pause in the data layer (`packages/data/src/chores/pause.ts`) with day keys and the family-day `addDays`. Give the migrated tree its own copy of `ChoreScheduleActions` that calls it.
2. **Every N weeks reopens as saved.** In [DetailedChoreForm](../../../components/sync/chores/DetailedChoreForm.tsx), read the interval, unit and weekdays back from a saved rule, so the parent sees what they chose.
3. **A first-due warning that means something.** Warn only when the first occurrence is a week or more after the start date. Both useful Hayes–Tran warnings were a week late. The nine false ones were weekend jobs a day or two later. This threshold is inferred from those 11 cases.
4. **Anytime reads "Anytime".** Drop the "3:00 AM–3:00 AM" range from the anytime summary in [timing.ts](../../../packages/data/src/chores/timing.ts):167.
5. **Search finds every job.** In [AllChoresInventory](../../../components/sync/chores/AllChoresInventory.tsx), a search covers every status. The status filter still narrows the list when the search is empty.
6. **Jobs with the same title can be told apart.** Wherever a job is named in a list, add a second line when another job has the same title: its people and its first and last dates, for example "Anna, Grace · 22 Mar to 11 Apr". That covers All chores, the time-off dialog, the routine step picker and the family review.
7. **Copy a job.** Add "Duplicate" to the chore detail. It opens the form filled in from the job, with no completions, for a parent to change the people or days.
8. **The routine editor asks who first.** Show "Who the new steps are for" ([RoutineEditor.tsx](../../../components/sync/routines/RoutineEditor.tsx):370) before the first step. Start with nobody chosen. Adding a step asks for at least one person.

**Pass when:**
- A pause from Mon 29 Mar, back Mon 12 Apr, skips exactly 29 Mar to 11 Apr in America/New_York, Europe/London, Australia/Sydney and Pacific/Auckland.
- The Hayes–Tran custody job reopens as saved.
- Their 11 first-due cases give 2 warnings.
- A job starting next week is found by search with the Active filter on.
- The Brennans' "Cook tea" jobs each show their own people and dates.
- Both Brennan routines can be built without removing a parent.
- A duplicated job saves with the new person and keeps the original unchanged.

## 4. The day list on phones and in big families

**All three families · phones and long lists.**

- At 390 px, the Brennans' day carousel sat behind a calendar button with no name. Tom needed it 11 times for three weekly reviews. The view-options button has no name either. Job titles and badges ran past the right edge.
- On the Kesslers' phones the offline badge was hidden, and routine rows lost their step names.
- Done jobs sat under a "Late" heading (Kesslers).
- The countdown pill said "in 10m" 45 minutes after a window closed, "in 11h 30m" for a morning job, and "+10m 0s over" on a won job (Kesslers).
- In the evening every open job carried a red "+9h 30m over" badge (Brennans).
- The Brennans' Family view held 37 to 66 jobs a day.
- A tick on a day already paid gave no notice at the time (Brennans).

1. **Days on a phone.** In the [chores header](../../../components/sync/chores/ChoresTracker.tsx) (around lines 939 to 956), keep "Previous day" and "Next day" on screen at every width, with the selected day's name between them. The strip toggle becomes "Choose a day", and the options button "View options", for screen readers too.
2. **Rows fit at 390 px.** Titles wrap, and badges move under the title. No element is wider than the viewport.
3. **The sync state shows on phones.** Show a compact [SyncBadge](../../../components/sync/SyncBadge.tsx) at every width, with its state in the accessible name.
4. **Routine rows keep their step names** at 390 px.
5. **Lateness that reads right.** A done job is never under "Late". Make the [CountdownPill](../../../components/sync/chores/CountdownPill.tsx) a pure function of the window, the time and the job's state, and test the Kesslers' three cases first. After an hour over, the pill says "Late" instead of a growing count. The hour is a judgement to confirm in the repeat run.
6. **A Family view for many jobs.** Add "Group by person" to View options, remembered on each device. Each person gets a heading with a count ("Francis · 4 of 10"), and their done jobs fold into "Done (6)". This is inferred to help a nine-child morning, and section 10 measures it.
7. **A tick on a paid day says so.** The status line reads "Mon 1 Mar is already paid. This will show as a correction at the next payday."
8. **XP says what it counts.** The sidebar's daily XP reads "XP today".

**Pass when:**
- In WebKit and Chromium at 390×844, a parent reviews the previous seven days without opening the strip.
- Document width equals viewport width on the Brennans' busiest day.
- Every icon button has a name in the accessibility tree.
- The Kesslers' three pill cases read correctly.
- Offline shows on a phone.
- With Group by person on, a 66-job Family view fits each person's open jobs under their heading.

## 5. Edits from a date

**Brennans · editing a rota rewrote the past.** Clare took Patrick off the pans on 18 April:

- 12 of 18 April days changed hands, and days back to 1 March showed done jobs as someone else's and not done.
- April's pay moved by up to 89p a child.
- Paid March reopened with an 87p deposit and a 24p withdrawal, both labelled "Review time off".

The cause is structural. `chore_assignees` and the chore's own columns hold one version of each job. The [schedule](../../../packages/data/src/chores/schedule.ts) replays every past day with today's assignees.

1. **Store a job's versions.** `chores` keeps what applies to every day: title, description, timing, sort order, the day-list flag, exdates and the pause. A new `chore_versions` table holds what applies from a date:
   - effective date, recurrence rule and its anchor date;
   - rotation type, joint, up for grabs;
   - weight, reward type, amount and currency;
   - who made the version, and when.

   `chore_version_assignees` holds each version's people and their order. A version also stores the person its rotation starts with, worked out at save time and never inferred later.

   A forward migration makes each chore's present columns into version 1, effective from its start date, and drops `chore_assignees`. Update the Postgres types, publication, sync configuration, device schema, write rules and the Instant mapping, as CLAUDE.md lists.
2. **The schedule reads the version for each day.** A job's occurrences are those of each version, between its effective date and the next version's. Rotation counts from the version's anchor and its starting person.
3. **The form asks "From when?".** Beside Save, "Applies from" starts on the family's today and allows any day back to the job's start. The preview lists the past days that change, and whose pay moves in a paid period ("A correction will be offered at payday"). A note on the form says that title, description and time of day change every day.
4. **Settlement follows the versions.** `assignedWeight` and `creditOf` read the version in force on each day. A settled period then changes only when a version, a time off or a tick is dated into it. The settled branch can recompute in full instead of patching the time-off weight (settlement.ts:341–342 and 420). Drop `allowance_settlements.time_off_weight`. A correction's label names the cause: "Wash the pans changed from Mon 12 Apr", "Time off for Thomas", or "Done after it was settled".
5. **Ending a job is a version too.** "Stop from" writes a version with no further occurrences, so the job's history stays. Scope 4's end dates build on this instead of editing the rule.

**Pass when:**
- The Brennans' pans edit, from 18 April, leaves 1 March to 17 April as they were shown. Under the present advancing rotation, which section 6 replaces, April pays Anna 69 of 103 weight (£16.08), Grace 254 of 305 (£18.32) and Patrick 124 of 217 (£13.71). March offers no correction.
- The same edit dated 15 March offers one correction per affected child, with its own label.
- A rota continues from the right person across an edit.
- Also test a weight change from a date, two devices editing the same job, an edit while offline, and stopping a job.

## 6. Time off that covers only the days off

**All three families · the advancing rotation.**

- Three sick days took Jonah's and Hazel's monthly zones for the rest of March. Zone weight was split 60/52/0/0 instead of 28 each (Kesslers).
- A sibling's correct tick refused Liam's six weeks off (Hayes–Tran). It refused Thomas's camp, entered after he came home, three times (Brennans).
- Anna's five days off moved the pans rota one place for 30 days (Brennans).
- A job with one person became "Uncovered". The Brennans' cat was on no one's list for 7 days, and only a signed-in parent saw a notice.
- Time-off lists held every job the person ever had: routine steps, one-offs from weeks before, and duplicate titles. It took 146 actions for the Kesslers' 7 entries.
- Routine steps stayed open for absent children: 628 of 1,152 for the Hayes–Tran family, and 88 for the Brennans' two sick children.

Start with [time-off.ts](../../../packages/data/src/chores/time-off.ts), [TimeOff.tsx](../../../components/sync/chores/TimeOff.tsx), `availableTurn` and `assigneesOn` in [schedule.ts](../../../packages/data/src/chores/schedule.ts), and the uncovered notice at [ChoresTracker.tsx](../../../components/sync/chores/ChoresTracker.tsx):792.

1. **Store a time off with its cover.**
   - Replace `chore_time_off` with `time_off`: person, first day off, back on, owe the turns back, who entered it, when, and a request id. Leave room for section 7's repeat columns.
   - Add `time_off_jobs`, one row per job, with its cover:
     - `rota`, the next available person on the rota;
     - `person`, a named stand-in;
     - `none`, skipped.
   - Migrate each existing group into one `time_off` with `rota` cover. Because this changes the rule they were entered under, the log notes it.
2. **Cover only the days off.** For each occurrence, the holder comes from the version's rotation, exactly as if nobody were away. If the holder is away that day, the job's cover decides:
   - the stand-in;
   - the first available person after the holder, that day only;
   - or nobody.

   Weekly and monthly blocks move only the days off, and the holder resumes on their return. A job that each person does for themselves (several people, no rotation) drops the absent person's share. Replace `availableTurn`'s cursor with this.
3. **Owed turns, when switched on.** Each covered day or block puts the absent person in the stand-in's debt on that job. After the return, at the stand-in's next turn, the absent person takes it, until the debt is clear. Replay this from the version's anchor so a short date range gives the same answer.
4. **A dialog built around the dates.** Choose the person and the dates first. Then list only the jobs they have in those dates, grouped:
   - **Rotas.** The stand-in starts on "Next on the rota".
   - **Only them.** A stand-in must be chosen: anyone, or "Nobody, skip it".
   - **Their own jobs.** Skipped.
   - **Routines.** One line per routine, which skips all of their steps.
   - **One-offs in these dates.**

   Everything is ticked, with "Select all" to clear it. The stand-in picker lists the family, minus the person and anyone else away. The preview keeps its day-by-day list and adds the pay effect. It uses section 3's titles.
5. **Never refuse because of a tick.** Remove the refusal at time-off.ts:66–71.
   - A tick inside the dates by anyone but the absent person stays, with its credit: "Done by Grace".
   - A tick by the absent person asks "Keep Thomas's tick?", answered Keep by default.
   - Days outside the dates cannot change.
   - Paid periods get corrections labelled "Time off for Thomas".
6. **Routines know who is away.** A person away has no routine steps that day, and routine rows count only people who are home.
7. **Uncovered is rare and can be acted on.** "Nobody" jobs show nothing. When a rota's default finds no one free, parents see one line a day, "1 job has no one today", with "Choose who covers", which opens the time off.

**Pass when:**
- The Kesslers' three sick days move only those days, and the zones split 28 each.
- After Anna's mocks the pans return to their order on 20 March.
- Thomas's camp saves on the Sunday night with his siblings' ticks kept, and his April pay rises by the 58p the camp cost.
- Peter's cat goes to the stand-in for 7 days with its weight, and no notice shows.
- Liam's six weeks save despite the tick.
- For A, B, C daily with B away on day 2: A, C, C, A, B, C without owed turns, and A, C, B, A, B, C with them.
- Also test everyone away, a block holder leaving and returning mid-block, overlapping time offs, cancelling, a version edit inside the dates, refresh, two devices, offline entry, and a correction after payday.

## 7. Repeating time off

**Hayes–Tran · custody weeks.**

- "Every 2 weeks" counts in Monday-to-Sunday weeks, so a Friday-to-Friday custody week could not be entered as one job. 18 jobs were wrong on the first days, and fixing them took 16 more jobs and 373 form actions.
- Routine steps stayed open for the children at their other parent's.

With repeating time off, custody jobs become plain daily jobs.

1. **Repeat a time off.** Add a repeat to `time_off`: every 1 to 4 weeks, with an optional last date. Also add a scope: "All their jobs, including new ones", or the jobs chosen. For a child who visits, add the inverse: "Only here on", for example alternate weekends from Friday and every Wednesday night. It is stored as the gaps between those stays.
2. **One place to set it.** The member's card in Settings gets "Time away", listing one-off and repeating entries. The time-off dialog gets "Repeats", using section 6's cover choices. Cover applies to every repeat.
3. **Say who is away.** The day list's person row and the sign-in picker show "Away until Fri 19 Mar".
4. **Everything follows it.** The day list, routines, calendar, dashboard, countdown, XP and pay all read the same resolved assignments, as 7.7C.7 already requires.

**Pass when:**
- The Hayes–Tran household is entered as daily jobs plus repeating time away, with no fortnightly rules.
- It reproduces the day lists of their corrected run on all 42 days.
- No routine step belongs to an absent child.
- Jack's full-time load is unchanged.
- Liam's turns on a shared rota pass on in away weeks and resume on his return.
- Pay matches.

## 8. Not today

**Brennans and Hayes–Tran · cancelled days.**

- The morning the baby came, 12 forest-school jobs stayed on six children's lists and cost them 44p.
- School jobs on Good Friday and Easter Monday counted against five Hayes–Tran children.

1. **A parent menu on the day list:** "Not today".
   - "Skip jobs": pick open jobs for the selected day. They are removed for that day only, and nobody is charged. Each skip is recorded as an exdate with the reason in history.
   - "Day off for…": a one-day time off for a person, with section 6's cover choices.
2. Ticked jobs are not offered for skipping.
3. Skipping a past day in a paid period offers a correction at payday.
4. Undo restores the day.

**Pass when:**
- The birth morning's 12 jobs can be skipped in one pass of the menu.
- March pay recovers the 44p.
- Good Friday's school jobs can be skipped for all five children together.
- Also test a skip on a rota day (the rota does not move), offline, two devices and undo.

## 9. The shared kitchen screen

**All three families · sign-ins.** The kitchen screen took 330 sign-ins in 35 days (Kesslers), 80 in 42 (Hayes–Tran) and 1,147 in 61 (Brennans). The Brennans' picker listed all 14 people, including a toddler and a newborn.

**Proposed, waiting for David.** This design is worked out from what David said on 21 December 2026. He has not seen it yet: the [mockup on a copy of the Brennans' tablet screen](kitchen-screen-mockup.html) opened for him as code. Change it after he has tried it.

What David said:

- **A quick switch that only works for ticking jobs,** the person's own or anyone else's.
- **Anything else needs a full sign-in,** with their PIN if they have one. After that it is a normal sign-in.
- **Ticking with nobody named is out.** When one child ticks for another, the family needs to know who did it.

The rest of this section is the proposal: one strip, called "Who's ticking?". Picking someone in it is not a sign-in. The sign-in a person needs for anything more is already set to them.

**Why not real sign-ins.** This comes from the code and the [migration plan](../../powersync-migration.md#one-database-per-person); nobody has timed it on the tablet.

- On PowerSync the server checks every sign-in, so a sign-in can't happen offline.
- Each person has their own local database, and a switch opens and fills it. The spike measured 0.25 to 0.75 s.
- The ticker stays on the shared sign-in that the screen already uses when nobody is signed in. Switching is therefore instant, and it works offline.

**Answers still to confirm.** David said "use your picks" to these before seeing the mockup:

- **No PIN to tick,** even for someone who has one. Any child may already tick anyone's job, so a PIN would only guard the name in "marked by".
- **Parents are in the strip** and tick as a child does: today's jobs only. Marking a job not done, another day's jobs and editing all ask for their PIN.
- **Picking yourself keeps the Family view.** With Group by person on (section 4, step 6), the ticker's group comes first.
- **A child's full sign-in on a shared screen ends after 3 minutes untouched.** A parent's still ends after 15.
- **The countdown and a routine's Run count as ticking.**
- **The ticker ends** 3 minutes after the screen was last touched, when Done is pressed, or when someone else is picked.

Steps:

1. **Who appears.** Add "Show on the sign-in screen" to each member's card in Settings, on by default. Turn it off for someone with no jobs and no money, such as a baby. The picker, the strip, "Someone else" and the Family view's person list all leave that person out.
2. **A shared screen.** Settings gains a "This device" card with the switch "This is a shared screen". A parent turns it on once on the kitchen tablet. The setting is kept in the device's own storage and never synced. The sign-in dialog's "Shared device mode" for parents starts from it.
3. **The ticker.** On a device whose session is the shared sign-in, the device keeps:
   - who is ticking and when the screen was last touched, in its own storage, never synced;
   - the last four people who ticked on it.

   The ticker clears after 3 minutes untouched, at Done, and when a full sign-in starts. A screen with someone signed in never has a ticker, so personal phones don't change. Provide it with the session (`components/sync/session.tsx`). The day list, routine rows, a task series inside a chore row and the countdown then record `signed-in member ?? ticker` as the person who acted.
4. **The strip.** The grey strip above the list (`ChoresTracker.tsx`, today "Shared device · Viewing Family") becomes "Who's ticking?". It shows the last four people as face buttons, and "Someone else", which opens the picker titled "Who's ticking?" and asks for no PIN. Once someone is picked the strip reads "Francis is ticking · Viewing Family", highlights their face and offers Done.
5. **Asking at the job.** With nobody ticking, tapping a job, a routine step or a task opens "Who's ticking?" next to it. The job's own person comes first, then the most recent tickers, then "Someone else". The person chosen gets the tick and becomes the ticker.
6. **The person button** (`UserMenu.tsx`) shows the ticker with a ring. Its menu offers "Sign in as Francis", "Someone else is ticking" and "Done ticking".
7. **The write rules.** Today every rule refuses the shared sign-in, because it names nobody. In `packages/data/src/policy/tables.ts` let it:
   - insert and update `chore_completions` under a child's checks, with `marked_by` left empty (the job's own person ticked it) or naming a family member;
   - insert `history_events` and their `history_event_members` for those ticks, with `actor_id` naming a family member;
   - start and change a `countdown_runs` row for any family member. The screen offers only the ticker's own run.

   Everything else stays refused: money, messages, chores, settings. The server can't check that the person named was at the screen. That is the honesty "Tap to enter" already has for children without a PIN, now also for people with one, by David's first answer. Add the shared sign-in's cells to `test/integration/server/write-rules-matrix.node.test.ts`.
8. **Going further.** Anything that needs a signed-in person opens a sign-in already set to the ticker: Dashboard, Discuss this, money, messages, a parent's action. It says "Francis, sign in to discuss this". Without a PIN it takes one tap; otherwise it asks for the PIN. It also offers "Not Francis? Choose someone else". With nobody ticking, it is today's "Who are you?".
9. **A full sign-in on a shared screen steps in.** In `packages/data/src/session/manager.ts`, any sign-in on a shared screen steps in over the shared sign-in, as a parent's does today. Signing out or timing out then returns to the kitchen view at once, offline too. In `sign-in-timing.ts`, a child who stepped in is signed out after 3 minutes untouched and a parent after 15. A session that stepped in already ignores "Remember me". On a device that isn't a shared screen, a sign-in behaves as it does today.

**Pass when:**

- The Brennans' busiest morning, replayed at the tablet, takes one tap per job once a child is picked, and at most two for the first job of a child who walks up. The only sign-ins left are for going beyond ticking. Section 10 measures this.
- Every tick says who made it: `marked_by` on someone else's job, and the history entry's actor on every tick.
- With the tablet offline, ticking and changing who's ticking both work. The ticks arrive, naming the ticker, when the tablet is back online.
- The write-rules matrix shows the shared sign-in ticking, un-ticking, running a countdown and writing those history entries, and refused for everything else.
- A parent picked in the strip gets only what a child gets. A child's full sign-in from the strip returns to the kitchen view after 3 minutes untouched, offline too. A parent's returns after 15.
- The babies do not appear. Undo, PINs, two devices and a personal phone all behave as they do today.

## 10. The large families again

Start only when 1 to 9 have passed. Run the Kesslers, the Hayes–Tran family and the Brennans again on empty installs:

- with the same seeds and the same devices;
- entering each household the way the fixes now allow: daily custody jobs with repeating time away, cover choices, "Not today" and edits from a date;
- driving every write through the screens and reading the database only to check.

Keep the first reports. Add a comparison to the [README](README.md) of what each problem became, with the same measures: form actions, sign-ins, notices, routine steps for absent children, currency picks, pay against the day lists, and corrections.

| Run | Required comparison |
| --- | --- |
| [Kesslers](ohio-homestead/report.md) | Zones 28 each after the sick days. The spring-break pause lands on the right days. No currency pick on a withdrawal. |
| [Hayes–Tran](nsw-blended/report.md) | Entered without fortnightly rules. No routine step for an absent child. Liam's time off saves. Balances in whole cents. |
| [Brennans](lancashire-home-ed/report.md) | The pans edit leaves March and early April untouched. Thomas's camp saves late. The cat has a stand-in. 12 forest-school jobs skipped on the birth morning. Lucy paid £11.33. Taps and sign-ins at the tablet, measured with the shared-screen design David settles on. |

## Delivery and checks

Follow the [7.7C delivery rules](../implementation-plan.md#delivery-and-checks).

- Make one focused commit per finished change. Each schema change gets a forward migration, database types, publication, sync configuration, device schema, write rules and mapping, held together by the contract tests.
- Run `node scripts/migrate/rehearse.mjs` after sections 2, 5 and 6, which reshape tables the family's data fills.
- Per item, run `npm test` and the browser specs for the area in Chromium, Firefox and WebKit. Run the full suite when the queue is done, and for any item that touches the frame, sign-in or the data layer everywhere.

## Implementation log

Nothing built yet.
