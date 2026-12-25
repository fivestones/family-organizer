# Large-family fixes · implementation plan

[Roadmap](../../../roadmap.md#next-up) · [The three runs compared](README.md) · [Kesslers](ohio-homestead/report.md) · [Hayes–Tran](nsw-blended/report.md) · [Brennans](lancashire-home-ed/report.md) · [The earlier plan, 7.7C](../implementation-plan.md)

The three large-family walkthroughs found problems the small households of 7.7C never met. This plan fixes them in the migrated app. Follow the 7.7D checklist in the roadmap. Each numbered section gives the order of work and the check that says it is done. Section 11 runs the three families again once the rest has passed.

Each section starts with what the runs measured, linked to the report. A step that depends on an inference, a threshold for example, says so.

**Order.** Work in number order, with one exception: do step 1 of [section 10](#10-headings-that-say-whose-and-when), the shared way to write a day, before section 1, because most sections add text with a date in it. Section 6 needs section 5. Sections 7 and 8 need section 6. Section 9 uses only "Group by person" from section 4.

## Decisions

David made these on December 21 and 22, 2026, after reading the three reports.

- **PowerSync only, as in 7.7C.** Change the migrated screens, the data layer and the Postgres services. The old app stays frozen. Where a migrated screen still imports a shared component (`components/allowance/*`, `components/CurrencySelector.tsx`, `components/ChoreScheduleActions.tsx`, `lib/chore-schedule.ts`), give the migrated tree its own copy and change that one.
- **Edits apply from a date.** Editing who is on a job, its days, its weight, its reward or its rotation applies from a date: today by default, earlier if the parent chooses. Days before that stay as they were shown and paid. A new title, description or time of day applies to every day.
- **Time off covers only the days off.** A stand-in does the absent person's turns on those days. After that, the rotation runs exactly as if nobody had been away. A parent can switch on "owe the turns back" for a time off. The person who was away then takes the stand-in's next turns. This replaces the advancing rotation David chose for [7.7C.7](../implementation-plan.md#7-time-off-and-advancing-rotations).
- **The parent picks a stand-in.** For each job in a time off, the dialog offers anyone in the family, or "Nobody, skip it". A rotation defaults to the next person in it.
- **A change of allowance partway through a period is prorated by day.**
- **Time off can repeat.** "Away every other week from Friday" covers all of a person's jobs and routine steps, including jobs added later.
- **This queue comes first in Next up**, before the remaining 7.7 migration work.
- **Anyone can check off chores on a device nobody is logged in on, after saying who they are** ([section 9](#9-checking-off-chores-with-nobody-logged-in)). Picking a name only lets that person check off chores. Anything more needs a full login, with their PIN if they have one. David tried the mockup and kept the design on December 22, 2026, with changes that section 9 includes.
- **"Remember me" says whose device it is** (section 9, step 2). There is no "shared screen" setting. David agreed to try this, as long as it can be changed later, so step 2 keeps the rule in one place.
- **A login without "Remember me" lasts 15 minutes untouched**, for children and parents alike. A name picked only to check off chores clears after 3.
- **When "Not today" skips a job that rotates, the skipped person's turn waits.** They do it the next time, and every later turn moves by one (section 8). Time off is different: there, nobody else's days move.
- **Headings say whose chores they are, and spell the day out where there is room** ([section 10](#10-headings-that-say-whose-and-when)): "Patrick's chores for Monday, March 1".
- **American English** in the app, the code and the documents. The British and Australian reports keep the words those families typed.

Decided while planning. These are easy to change if David disagrees:

- **"Not today" is a parent action on the day list** (section 8). A household calendar of school breaks, used by jobs marked "school days only", goes to the [idea backlog](../../organized-aspirational-features.md#chores-scheduling-and-chore-views).
- **Copying a job and a Family view grouped by person are in scope** (sections 3 and 4). Both answer measured setup and day-list costs.
- **A payday split rule** ("10% to Give, 30% to Save") and **dusk and dawn windows** go to the idea backlog. Each came from one family, as an inference, not a measured cost.
- **A main currency in Settings** (section 1). The money forms need one family default, and nothing stores one today.
- **An edit can also start on a future day**, and it carries through changes already planned after it (section 5, steps 3 and 4).
- **A new job added during someone's repeating time away** follows that time off's own default (section 7, step 1).
- **An afternoon changeover is a switch on a repeating time off** (section 7, step 1). Without it, a Friday-to-Friday week would give a child who leaves after school none of Friday morning's jobs, and one who arrives after school all of them.

## 1. Money in the family's currency

**All three families · plain defects.**

- Every one of the Brennans' 16 deposits opened in US dollars.
- The Hayes–Tran reward picker had no AUD ("No unit found").
- The Kesslers picked a currency on every withdrawal, though they only ever had dollars.
- Once Granny's euros arrived, 8 of 8 Spend-to-Save moves asked for a currency.
- Jack's $13.63 was stored as 13.629999999999999, which stopped him withdrawing the whole of his Spend envelope.
- The payday page shows a "Simulated Date" control (Kesslers, and the Brennans on a phone).

Start with [MemberAllowanceDetail](../../../components/sync/money/MemberAllowanceDetail.tsx), the shared `TransferFundsForm`, `WithdrawForm` and `CombinedBalanceDisplay` under `components/allowance/`, the shared [CurrencySelector](../../../components/CurrencySelector.tsx), the [payday page](../../../app/sync/allowance-distribution/page.tsx) and the [finance service](../../../lib/server/finance.ts).

1. **Main currency.** Add "Main currency" to Settings, beside the enabled currencies, stored as a `mainCurrency` setting that only parents write. Until a parent chooses, use the currency most of the ledger's entries are in. A household with no money yet gets a suggestion from the device locale: en-GB gives GBP, en-AU gives AUD. Every money form starts from it:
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
7. **Balances to the unit's precision.** Round every balance write to the unit's precision, as the settlement paths already do. Deposits, withdrawals and transfers do not (finance.ts:335, 380–381, 432). A migration rounds existing `envelope_balances` rows and logs each change. One that would move by more than half a cent is left as it is and logged. (This said each change was expected to be under a millionth. In the family's own data two of ten balances hold real fractions of a cent.)
8. **No debugging controls for parents.** Show the "Simulated Date" control (page.tsx:540) only when the time machine is enabled, and make sure a production build in the browser counts as not enabled.

**Pass when:**
- A new household in en-GB, en-AU and en-US sees its own currency first in every money form, and AUD appears in the reward picker.
- An imported household with two currencies starts from the one it uses most, and a parent can change it.
- A one-currency withdrawal needs no currency pick.
- A Spend envelope holding GBP and EUR moves GBP to Save without a pick.
- Clothes money is deposited straight into Clothes.
- $13.63 deposited, then withdrawn whole, leaves exactly 0.
- The payday page has no Simulated Date at 390 and 1280 px.
- No screen shows two currencies under "Combined".
- Test offline and two devices for the waiting state.

## 2. Pay changes partway through a period

**Brennans · Lucy's raise.** Lucy went from £12 to £14 a month from April 10. All of April was paid at £14: £11.84 for 208 of 246 weight. The base comes from the terms in force on the period's last day: `versionOn(terms, piece.end)` in [payday.ts](../../../packages/data/src/chores/payday.ts):234, and again in [allowance-board.ts](../../../packages/data/src/chores/allowance-board.ts):313 and 322.

1. A period's base is the sum, over each terms version in force during it, of amount × days in force ÷ days in a whole cycle. Partial periods already scale by `cycleFraction`. Split that fraction by version. A change of unit partway through gives a base in two units. The settlement's entitlement is already per unit.
2. Store the split. Replace the settlement's `terms_id`, `cycle_fraction` and `allowance_amount` with `base_parts` (terms id, first and last day, amount, unit, fraction), with a forward migration that turns each existing row into one part. Update the device schema, sync configuration, write rules and mapping.
3. Under "Chore share", payday and the member's page show "9 days at £12.00 · 21 days at £14.00". When a new version's date falls inside the current period, the terms form shows the effect.
4. A version dated into a settled period produces one correction through the existing path. Its label is "Allowance changed from Sat, Apr 10", not "Review time off".

**Pass when:**
- Lucy's April base is £13.40, and she is paid £11.33 for 208 of 246 weight.
- A change dated on a period's first day pays as today.
- A change dated into a paid period offers one correction, and a retry or second device does not offer it twice.
- Repeat for weekly, every-two-weeks and monthly paydays, a rewards-only child gaining a base mid-period, a base removed mid-period, and a change of unit.

## 3. The chore form and the lists of chores

**All three families · setup and edits.**

- A week's pause set in New York skipped each day one day early, so piano appeared on both ends of spring break (Kesslers).
- The first-due warning fired 11 times for the Hayes–Tran family and was useful twice.
- An every-2-weeks job reopened with its days hidden (Hayes–Tran).
- "Starts later" hid new jobs from a search (Hayes–Tran).
- "Cook tea" appeared four times and "Tidy the front room for the midwife" three times, with nothing to tell them apart (Brennans).
- The routine editor put a parent on every step in all three families. Its "who" group only appears after the first step (Brennans).
- Setting up took 13 to 15 form actions a job. Seven of the Kesslers' 65 jobs were near copies of another.

1. **Pause dates in family days.** The shared [lib/chore-schedule.ts](../../../lib/chore-schedule.ts):384 turns `resumeOn − 1 day` into a date with date-fns `format`, which uses the device's own time zone. West of UTC, the UTC midnight it formats falls on the day before. Write the pause in the data layer (`packages/data/src/chores/pause.ts`) with day keys and the family-day `addDays`. Give the migrated tree its own copy of `ChoreScheduleActions` that calls it. A pause saved by the old app keeps the wrong days it was saved with. The export of October 12 has no pause with an end date, so nothing needs repairing today. Look again at the final import, and re-enter any that has not ended yet.
2. **Every N weeks reopens as saved.** In [DetailedChoreForm](../../../components/sync/chores/DetailedChoreForm.tsx), read the interval, unit and weekdays back from a saved rule, so the parent sees what they chose.
3. **A first-due warning that means something.** Warn only when the first occurrence is a week or more after the start date. Both useful Hayes–Tran warnings were a week late. The nine false ones were weekend jobs a day or two later. This threshold is inferred from those 11 cases.
4. **Anytime reads "Anytime".** Drop the "3:00 AM–3:00 AM" range from the anytime summary in [timing.ts](../../../packages/data/src/chores/timing.ts):167.
5. **Search finds every job.** Add a search box to [AllChoresInventory](../../../components/sync/chores/AllChoresInventory.tsx), which had only filters. It searches titles and people across every status. The status filter still narrows the list when the search is empty.
6. **Jobs with the same title can be told apart.** Wherever a job is named in a list, add a second line when another job has the same title: its people and its first and last dates, for example "Anna, Grace · Mar 22 to Apr 11". That covers All chores, the time-off dialog, the routine step picker and the family review.
7. **Copy a job.** Add "Duplicate" to the chore detail. It opens the form filled in from the job, with no completions, for a parent to change the people or days. The copy starts at the job's next turn, so it owes nobody work or pay for days gone by, and an every-two-weeks job stays in the same weeks. Its pause, skipped days and time off stay with the original.
8. **The routine editor asks who first.** Show "Who the new steps are for" ([RoutineEditor.tsx](../../../components/sync/routines/RoutineEditor.tsx):370) before the first step. Start with nobody chosen. Adding a step asks for at least one person.

**Pass when:**
- A pause from Mon, Mar 29, back Mon, Apr 12, skips exactly Mar 29 to Apr 11 in America/New_York, Europe/London, Australia/Sydney and Pacific/Auckland.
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
- Checking off a chore on a day already paid gave no notice at the time (Brennans).

1. **Days on a phone.** In the [chores header](../../../components/sync/chores/ChoresTracker.tsx) (around lines 939 to 956), keep "Previous day" and "Next day" on screen at every width, with the selected day's name between them. The strip toggle becomes "Choose a day", and the options button "View options", for screen readers too.
2. **Rows fit at 390 px.** Titles wrap, and badges move under the title. No element is wider than the viewport.
3. **The sync state shows on phones.** Show a compact [SyncBadge](../../../components/sync/SyncBadge.tsx) at every width, with its state in the accessible name.
4. **Routine rows keep their step names** at 390 px.
5. **Lateness that reads right.** A done job is never under "Late": once its time has passed it goes under "Done", at the end of the list. Make the [CountdownPill](../../../components/sync/chores/CountdownPill.tsx) a pure function of the window, the time and the job's state, and test the Kesslers' three cases first. After an hour over, the pill says "Late" instead of a growing count. The hour is a judgement to confirm in the repeat run.
6. **A Family view for many jobs.** Add "Group by person" to View options, remembered on each device. Each person gets a heading with a count ("Francis · 4 of 10 left"), and their done jobs fold into "Done (6)". Jobs up for grabs come last, under a heading of their own. This is inferred to help a nine-child morning, and section 11 measures it.
7. **Checking off a chore on a paid day says so.** The status line reads "Monday, March 1 is already paid. This will show as a correction at the next payday."
8. **XP says what it counts.** The sidebar's daily XP reads "XP today".

**Pass when:**
- In WebKit and Chromium at 390×844, a parent reviews the previous seven days without opening the strip.
- Document width equals viewport width on the Brennans' busiest day.
- Every icon button has a name in the accessibility tree.
- The Kesslers' three pill cases read correctly.
- Offline shows on a phone.
- With Group by person on, a 66-job Family view fits each person's open jobs under their heading.

## 5. Edits from a date

**Brennans · editing a rotation rewrote the past.** Clare took Patrick off the pans on April 18:

- 12 of the first 18 days of April changed hands, and days back to March 1 showed done jobs as someone else's and not done.
- April's pay moved by up to 89p a child.
- Paid March reopened with an 87p deposit and a 24p withdrawal, both labeled "Review time off".

The cause is structural. `chore_assignees` and the chore's own columns hold one version of each job. The [schedule](../../../packages/data/src/chores/schedule.ts) replays every past day with today's assignees.

1. **Store a job's versions.** `chores` keeps what applies to every day: title, description, timing, sort order, the day-list flag, exdates and the pause. A new `chore_versions` table holds what applies from a date:
   - effective date, recurrence rule and its anchor date;
   - rotation type, joint, up for grabs;
   - weight, reward type, amount and currency;
   - who made the version, and when.

   A version holds only what changed on its day. A field left empty is as it was the day before. The people are one ordered list on the version, because of two parents' lists the later must win whole. A version also stores the person its rotation starts with, worked out at save time and never inferred later.

   There is one version per job and first day. Build its id from the two, as the join tables do, so two devices that edit the same job from the same day write one row, and each field keeps its latest value.

   A forward migration makes each chore's present columns into version 1, effective from its start date, and drops `chore_assignees`. Update the Postgres types, publication, sync configuration, device schema, write rules and the Instant mapping, as CLAUDE.md lists.
2. **The schedule reads the version for each day.** A job's occurrences are those of each version, between its effective date and the next version's. Rotation counts from the version's first day and its starting person, in blocks that line up with the repeat's start.
3. **The form asks "From when?".** Beside Save, "Applies from" starts on the family's today. It allows any day back to the job's start, and any future day, so a new school term can be set up ahead. The form shows the job as it is on the day chosen. The preview lists the past days that change, and whose pay moves in a paid period ("A correction will be offered at payday"). A note on the form says that title, description and time of day change every day.
4. **An edit carries through later versions.** The fields a parent changed are written to the version for that day alone, and hold until a later version that changed the same field itself. So a new weight from April 1 also holds after the people changed on April 18, and a weight already planned for May 1 stays. The preview names any later change that stays: "A change from Saturday, May 1 is already planned."
5. **Settlement follows the versions.** `assignedWeight` and `creditOf` read the version in force on each day. A settled period then changes only when a version, a time off or a checkoff is dated into it. The settled branch recomputes in full instead of patching the time-off weight (settlement.ts:341–342 and 420). Drop `allowance_settlements.time_off_weight`, and record in `assigned_weights` what each job put into the total, so a correction can name the job that changed. A job that is deleted keeps its part, so its settled pay stays. A correction's label names the cause: "Wash the pans changed from Mon, Apr 12", "Time off for Thomas", or "Done after it was settled".
6. **Ending a job is a version too.** "Stop from" writes a version with no further occurrences, so the job's history stays. Scope 4's end dates build on this instead of editing the rule.

**Pass when:**
- The Brennans' pans edit, from April 18, leaves March 1 to April 17 as they were shown. Under the present advancing rotation, which section 6 replaces, April pays Anna 69 of 103 weight (£16.08), Grace 254 of 305 (£18.32) and Patrick 124 of 217 (£13.71). March offers no correction.
- The same edit dated March 15 offers one correction per affected child, with its own label.
- A rotation continues from the right person across an edit.
- An edit from an earlier day keeps a later version's own changes and carries through the rest. An edit from a future day changes nothing until then.
- Also test a weight change from a date, two devices editing the same job, an edit while offline, and stopping a job.

## 6. Time off that covers only the days off

**All three families · the advancing rotation.**

- Three sick days took Jonah's and Hazel's monthly zones for the rest of March. Zone weight was split 60/52/0/0 instead of 28 each (Kesslers).
- A sibling's correct checkoff blocked Liam's six weeks off (Hayes–Tran). One also blocked Thomas's camp, entered after he came home, three times (Brennans).
- Anna's five days off moved the pans rotation one place for 30 days (Brennans).
- A job with one person became "Uncovered". The Brennans' cat was on no one's list for 7 days, and only a signed-in parent saw a notice.
- Time-off lists held every job the person ever had: routine steps, one-offs from weeks before, and duplicate titles. It took 146 actions for the Kesslers' 7 entries.
- Routine steps stayed open for absent children: 628 of 1,152 for the Hayes–Tran family, and 88 for the Brennans' two sick children.

Start with [time-off.ts](../../../packages/data/src/chores/time-off.ts), [TimeOff.tsx](../../../components/sync/chores/TimeOff.tsx), `availableTurn` and `assigneesOn` in [schedule.ts](../../../packages/data/src/chores/schedule.ts), and the uncovered notice at [ChoresTracker.tsx](../../../components/sync/chores/ChoresTracker.tsx):792.

1. **Store a time off with its cover.**
   - Replace `chore_time_off` with `time_off`: person, first day off, back on, whether it covers every job or only the ones chosen, the day from which turns are owed back, who entered it and when. The row's id is chosen by the device, so an upload sent twice makes one time off. Leave room for section 7's repeat columns.
   - Add `time_off_jobs`, with a row for each job that is covered some other way than the time off itself says, or that was chosen when not every job was. Its cover is one of:
     - `rotation`, the next available person in the rotation;
     - `person`, a named stand-in;
     - `none`, skipped.
   - `time_off` also holds the cover for a job with no row of its own: next in the rotation where there is one, and otherwise the stand-in or "Nobody" chosen for the whole time off.
   - The same row says what happened on days that were over when the time off was entered: who had already done the job, or that nobody had. Those days don't go to a stand-in.
   - Migrate each existing group into one `time_off` with `rotation` cover. Because this changes the rule they were entered under, the log notes it.
2. **Cover only the days off.** For each occurrence, the holder comes from the version's rotation, exactly as if nobody were away. If the holder is away that day, the job's cover decides:
   - the stand-in;
   - the first available person after the holder, that day only;
   - or nobody.

   Weekly and monthly blocks move only the days off, and the holder resumes on their return. A job that each person does for themselves (several people, no rotation) drops the absent person's share. Replace `availableTurn`'s cursor with this.
3. **Owed turns, when switched on.** Each covered day or block puts the absent person in the stand-in's debt on that job. After the return, at the stand-in's next turn, the absent person takes it, until the debt is clear. Replay this from the version's anchor so a short date range gives the same answer. A debt carries into the job's next version while both people are still on the job, and is dropped when either leaves it.
4. **A dialog built around the dates.** Choose the person and the dates first. Then list only the jobs they have in those dates, grouped:
   - **Rotations.** The stand-in starts on "Next in the rotation".
   - **Only them.** A stand-in must be chosen: anyone, or "Nobody, skip it".
   - **Their own jobs.** Skipped.
   - **Routines.** One line per routine, which skips all of their steps.
   - **One-offs in these dates.**

   Everything starts checked, with "Select all" to clear it. The stand-in picker lists the family, minus the person and anyone else away. The preview keeps its day-by-day list and adds the pay effect. It uses section 3's titles.
5. **Never refuse because of a checkoff.** Remove the refusal at time-off.ts:66–71.
   - A checkoff inside the dates by anyone but the absent person stays, with its credit: "Done by Grace".
   - A checkoff by the absent person asks "Keep Thomas's checkoff?", answered Keep by default.
   - A day that is over, with the job not done, is nobody's. "Give the days before today to whoever covers" passes it to the stand-in, and starts off.
   - Days outside the dates cannot change.
   - Paid periods get corrections labeled "Time off for Thomas".
6. **Routines know who is away.** A person away has no routine steps that day, and routine rows count only people who are home.
7. **Uncovered is rare and can be acted on.** "Nobody" jobs show nothing. When a rotation's default finds no one free, parents see one line a day, "1 job has no one today", with "Choose who covers", which opens the time off.

**Pass when:**
- The Kesslers' three sick days move only those days, and the zones split 28 each.
- After Anna's practice exams the pans return to their order on March 20.
- Thomas's camp saves on the Sunday night with his siblings' checkoffs kept, and his April pay rises by what Saturday's and Sunday's jobs cost him: 56p with his own checkoff kept, 61p with it undone.
- Peter's cat goes to the stand-in for 7 days with its weight, and no notice shows.
- Liam's six weeks save despite the checkoff.
- For A, B, C daily with B away on day 2: A, C, C, A, B, C without owed turns, and A, C, B, A, B, C with them.
- Also test everyone away, a block holder leaving and returning mid-block, overlapping time offs, cancelling, a version edit inside the dates, refresh, two devices, offline entry, and a correction after payday.

## 7. Repeating time off

**Hayes–Tran · custody weeks.**

- "Every 2 weeks" counts in Monday-to-Sunday weeks, so a Friday-to-Friday custody week could not be entered as one job. 18 jobs were wrong on the first days, and fixing them took 16 more jobs and 373 form actions.
- Routine steps stayed open for the children at their other parent's.

With repeating time off, custody jobs become plain daily jobs.

1. **Repeat a time off.** Add a repeat to `time_off`: every 1 to 4 weeks, with an optional last date. Also add a scope: "All their jobs, including new ones", or the jobs chosen. A job added later takes the time off's own cover from section 6, which starts on "Nobody, skip it" for a job only they do. The new job's form says so: "Liam is away every other week from Friday. Nobody covers this then", with a link to change it. For a child who visits, add the inverse: "Only here on", for example alternate weekends from Friday and every Wednesday night. The days they are here are stored, so the form opens again as it was filled in, and every other day of the cycle is a day off.
   - **An afternoon changeover.** A child who leaves on Friday after school still does that morning's jobs, and one who comes back on Friday after school does not. A switch, "Liam leaves and comes back in the afternoon", makes each job due by noon go by the day before. It starts off.
   - **Stopping it.** "Remove…" on one that has been repeating offers "Stop from today", which leaves the days before as they were, or taking all of it away.
2. **One place to set it.** The member's card in Settings gets "Time away", listing one-off and repeating entries. The time-off dialog gets "Repeats", using section 6's cover choices. Cover applies to every repeat.
3. **Say who is away.** The day list's person row and the login picker show "Away until Fri, Mar 19".
4. **Everything follows it.** The day list, routines, calendar, dashboard, countdown, XP and pay all read the same resolved assignments, as 7.7C.7 already requires.

**Pass when:**
- The Hayes–Tran household is entered as daily jobs plus repeating time away, with no every-two-weeks rules.
- It reproduces the day lists of their corrected run on all 42 days.
- No routine step belongs to an absent child.
- Jack's full-time load is unchanged.
- A job given to Liam in week 3 is skipped in his away weeks without editing the time off.
- Liam's turns in a shared rotation pass on in away weeks and resume on his return.
- Pay matches.

## 8. Not today

**Brennans and Hayes–Tran · canceled days.**

- The morning the baby came, 12 forest-school jobs stayed on six children's lists and cost them 44p.
- School jobs on Good Friday and Easter Monday counted against five Hayes–Tran children.

1. **A parent menu on the day list:** "Not today".
   - "Skip jobs": pick open jobs for the selected day. They are removed for that day only, for everyone on them, and nobody is charged.
   - "Day off for…": a one-day time off for a person, with section 6's cover choices.
2. **Store each skip.** Add `chore_skips`: the job, the day, the reason, who skipped it and when, with an id built from the job and the day so two devices make one skip. Only parents write it. Skips are kept apart from `exdates`, which pauses and imports go on using as they do now.
3. **On a rotation, the skipped person's turn waits** (David, December 22, 2026). With Ezra, Naomi and Jonah on the dishes one night each, skipping Ezra's night gives him the next one, and every later night moves by one.
   - *Nights already past never change hands.* The waiting turn goes to the first turn after both the skipped day and the day the skip was entered. Skipping last Monday on Thursday gives Ezra Friday, and leaves Tuesday to Thursday as they were.
   - *Weekly and monthly rotations* move only when every day of that week or month is skipped. One skipped day leaves the rest with the same person.
   - *If the person whose turn it was is away,* the turn that waits is theirs, not the stand-in's.
   - Build it into the same walk through a job's turns as sections 5 and 6. A waiting turn carries into the job's next version while its person is still on the job.
   - The menu says what will happen before it saves: "Ezra does the dishes tomorrow instead. Later turns move by one."
4. Jobs already checked off are not offered for skipping.
5. Skipping a past day in a paid period offers a correction at payday.
6. **Undo restores the day** and the turns after it. On a rotation it is offered until the turn that waited comes due, because undoing it later would change nights already past.

**Pass when:**
- The birth morning's 12 jobs can be skipped in one pass of the menu.
- March pay recovers the 44p.
- Good Friday's school jobs can be skipped for all five children together.
- For A, B, C daily with day 2 skipped on the day: A, –, B, C, A, B. Skipped on day 4 instead: A, –, C, A, B, B, C.
- For the same three, "Day off for B" on day 2 moves nobody else's day: A, C, C, A, B, C.
- Also test one day and then a whole week skipped in a weekly rotation, a skip while its person is away, offline, two devices skipping the same job, and undo.

## 9. Checking off chores with nobody logged in

**All three families · logins.** One device in each kitchen was shared by the children who had none of their own. It took 330 logins in 35 days (Kesslers), 80 in 42 (Hayes–Tran) and 1,147 in 61 (Brennans). The Brennans' picker listed all 14 people, including a toddler and a newborn. The same thing happens on any iPad passed between children.

**What David decided**, after trying a first mockup on December 22, 2026. The [mockup kept here](who-is-checking-off-mockup.html) is the next version, with his changes:

- **Picking a name only lets that person check off chores,** their own or anyone else's. It is not a login.
- **Anything else needs a full login,** with their PIN if they have one. After that it is a normal login.
- **Nothing is checked off without a name.** When one child does it for another, the family needs to know who did.
- **It works on any device nobody is logged in on.** There is nothing to turn on.
- **The names stay put.** They never change order or place.
- **The person button opens the same names,** with "Log in" at the bottom of its menu.
- **The words are "Who's checking off chores?"**

He also kept these recommendations:

- **No PIN to check off,** even for someone who has one. Any child may already check off anyone's chore, so a PIN would only guard the name recorded.
- **Parents are in the list** and check off as a child does: today's chores only. A parent's "Not done" mark, another day's chores and editing all need their login.
- **Picking yourself keeps the Family view.** With Group by person on (section 4, step 6), the picked person's group comes first.
- **The countdown and a routine's Run count as checking off.**
- **Unchecking works as it does today.** With a name picked, tapping one of today's finished chores marks it open again, and history says who did that.
- **The pick ends** 3 minutes after the screen was last touched, when Done is pressed, or when someone else is picked.

**Why this isn't a fast login.** This comes from the code and the [migration plan](../../powersync-migration.md#one-database-per-person); nobody has timed it on a tablet.

- On PowerSync the server checks every login, so a login can't happen offline.
- Each person has their own local database, and a switch opens and fills it. The spike measured 0.25 to 0.75 s.
- With nobody logged in, a device already takes the shared session by itself (`Ready` in [PowerSyncApp.tsx](../../../components/sync/PowerSyncApp.tsx)). Picking a name stays on that session, so it is instant and works offline.

In the code, call the picked person the *marker*, after the `marked_by` column.

1. **Who appears.** Everyone in the family, in the family's own order, which is the sidebar's and which a parent sets by dragging. Add "Show on the login screen" to each member's card in Settings, on by default. Turn it off for someone with no chores and no money, such as a baby. The names, the login picker and the Family view's person list all leave that person out. The Family view still shows them on a day they have a chore. The last parent cannot be turned off, because nobody could then log in to undo it. This is a new `show_on_login` column on `family_members`. With nobody in the family yet, the strip does not appear and first-parent setup works as today.
2. **"Remember me" says whose device it is.** It is the one thing that tells a person's own phone from a shared iPad, and it replaces "Shared device mode" in the [login dialog](../../../components/sync/auth/LoginModal.tsx) and the one-hour limit in `sign-in-timing.ts`.
   - *Checked:* the device rests on that person, with no time limit, as today. It never shows the names.
   - *Not checked:* anyone steps in over the shared view, as a parent does today, and is logged out after 15 minutes untouched. The device then goes back to the shared view at once, offline too. A child's own running countdown keeps them logged in until it stops. A parent's doesn't.
   - Its line in the dialog says so: "Leave this off on a device you share."
   - Keep it with the resting person in [manager.ts](../../../packages/data/src/session/manager.ts). Today it is one flag for the whole browser, and every login overwrites it. By reading the code, a parent who logs in on a child's remembered iPad without checking it leaves the child on the one-hour limit.
   - A login over a remembered child goes back to that child. A login over a remembered **parent** ends the parent's session, and the device rests on the shared view. That needs a shared session, so ask for one in the same step, while the device is online. A device must never return to a parent without their PIN.
   - **Keep it easy to change.** David wants to try this and may change it. Put the whole rule in one function beside manager.ts: given who is logging in, whether they checked the box and whom the device rests on, it says whom the device rests on next and how long the login lasts. Nothing else reads the checkbox. Keep the two times as named constants. A setting for each device, or other times, is then a change to that function alone, with no migration.
   - **At cutover,** every device starts logged out and shows the names. Each person logs in once on their own devices with "Remember me" checked. The [cutover steps](../../powersync-migration.md#phase-8--rehearsal-and-cutover) say so. On staging, a device whose old flag is set keeps its person remembered.
3. **The marker.** On a device resting on the shared session with nobody logged in, keep who was picked and when the screen was last touched, in the device's own storage, never synced. Clear it after 3 minutes untouched, at Done, and when a login starts. Provide it with the session (`components/sync/session.tsx`). The day list, routine rows, shared-chore checkoffs, a task series inside a chore row and the countdown then record `logged-in member ?? marker`. A running countdown keeps its marker until it stops, however long a step takes. Every tab of the browser shares the one marker.
4. **The names above the list.** The gray strip in [ChoresTracker.tsx](../../../components/sync/chores/ChoresTracker.tsx) (today "Shared device · Viewing Family") asks "Who's checking off chores?" over one button per person: photo and name. The person picked has to look selected in the list itself: their button turns dark, with a ring around it and a green check on their photo, without moving. The strip stays gray. The line above reads "Naomi is checking off chores", with Done. The names look the same way in the person button's menu, and for whoever is logged in (step 5). The names wrap onto more lines when they don't fit. On a phone they stay on one line that scrolls sideways, far enough to show the person picked.
5. **Handing over from a login.** While someone is logged in without "Remember me", the names stay in the strip under "Naomi is logged in". Picking another name logs Naomi out and hands over, so the next child isn't recorded as Naomi. This works offline. It applies only when the device rests on the shared view. A parent who steps in on a child's remembered iPad sees "Log out", which goes back to that child.
   - **Nothing sits unsent.** Today a login closes the resting person's database, and whatever it had not sent waits until the device goes back to it. A child who checks off a chore and logs in straight away would not see it. Keep the shared session's database sending while someone is logged in over it, as the manager already does for a person who has left, but without emptying it.
   - **Drafts belong to a person.** Unsent messages and task updates are saved in the browser by thread or task, not by person ([FamilyMessagesPage.tsx](../../../components/sync/messages/FamilyMessagesPage.tsx):207, [TaskUpdatePanel.tsx](../../../components/sync/tasks/TaskUpdatePanel.tsx):100). Add the person to both keys, so a draft waits for the child who wrote it and the next child doesn't see it.
6. **Asking at the chore.** With nobody picked, tapping a chore, a routine step or a task opens the same names beside it, in the same order, with the chore's own person outlined. The person picked checks it off and stays picked.
7. **The person button.** [UserMenu.tsx](../../../components/sync/auth/UserMenu.tsx) already has this button and a "Log in" item. With nobody logged in, its menu reads "Shared screen · Nobody is logged in" (today "Guest Access"), then the names, then "Log in". With someone picked, it adds "Done checking off" and "Log in as Naomi", and the button gets a ring. It is in the header, so a name can be picked from any page. While someone is logged in, the menu keeps today's "Switch User" and "Log out". "Auto-expires after 15 min idle" shows for anyone logged in without "Remember me", not only parents.
8. **The write rules.** Today the rules refuse the shared session's checkoffs, because it names nobody. In `packages/data/src/policy/tables.ts` let it:
   - insert and update `chore_completions`, unchecking included, under a child's checks, with `marked_by` left empty (the chore's own person did it) or naming a family member;
   - insert `history_events` and their `history_event_members` for those checkoffs, with `actor_id` naming a family member;
   - start and change a `countdown_runs` row for any family member. The screen offers only the marker's own run.

   Money, messages, chores and settings stay as they are. The server can't check that the person named was at the screen. "Tap to enter" already trusts children without a PIN that way, and this extends it to people with one. Add the shared session's cells to `test/integration/server/write-rules-matrix.node.test.ts`.
9. **Going further.** Pages that open today with nobody logged in, such as the Dashboard, still do. Whatever needs a login opens the dialog already set to the marker: "Naomi, log in to discuss this". Today "Discuss this" only says it is unable to open. Without a PIN it takes one tap; otherwise it asks for the PIN. It also offers "Not Naomi?". With nobody picked, it is today's "Who are you?".
10. **American wording on the way.** Two lines in the new screens still say "tick": "Un-ticking a chore" ([RefusalList.tsx](../../../components/sync/RefusalList.tsx):9) and "until it is ticked off" ([RoutineEditor.tsx](../../../components/sync/routines/RoutineEditor.tsx):40).

**Pass when:**

- A freshly activated device, a logged-out phone and a tablet with nobody logged in all show the names, with no setting changed.
- The names keep their order and place through picks, checkoffs, a reload and a timeout, at 390, 800 and 1280 px.
- The Brennans' busiest morning, replayed at the tablet, takes one tap per chore once a child is picked, and at most two for the first chore of a child who walks up. Section 11 measures this.
- Every checkoff says who made it: `marked_by` on someone else's chore, and the history entry's actor on every one.
- Offline, checking off and changing who is picked both work. The checkoffs arrive, naming the marker, when the device is back online.
- The write-rules matrix shows the shared session checking off, undoing, running a countdown and writing those history entries, and refused for money, messages and another person's record.
- A picked name clears after 3 minutes untouched. A login without "Remember me", a child's or a parent's, returns to the names after 15, offline too. A child following a 30-minute countdown step stays logged in. A remembered child is still remembered after a parent steps in and out.
- A chore checked off just before a login shows as done to the person who logs in.
- A message one child leaves half written is not shown to the next child, and is there when the first logs in again.
- Changing the time limits, or letting a device be marked as shared by hand, touches the one rule function and its tests.
- A remembered parent's phone, handed to a child who logs in, asks for the parent's PIN afterward.
- Babies turned off in Settings do not appear. The last parent cannot be hidden. Undo, PINs, two devices and two tabs behave as they do today.

## 10. Headings that say whose and when

**David · December 22, 2026.** The Chores page is headed "Chores for Mon, Mar 1", with the person in small gray text below. He wants the person in the heading and the date spelled out, throughout the app, with the short date only where space is tight.

What the code does now:

- The heading and the gray line are built at [ChoresTracker.tsx](../../../components/sync/chores/ChoresTracker.tsx):613–628. The browser tests read the old heading in five places and the strip's "Viewing …" in three ([chore-day.spec.ts](../../../e2e-sync/chore-day.spec.ts)). They change with it.
- The day-month order follows the device's region. The mockup's "Mon 1 Mar" was copied from a simulated British tablet. A US device shows "Mon, Mar 1". The header's date is the exception: it is always American (PowerSyncApp.tsx:183).
- About 40 places in 23 files of the new screens ask for a short month, each with its own options.

1. **One way to write a day.** Add `dayName(day, 'full' | 'short')` beside `formatDay` in [family-day.ts](../../../packages/data/src/chores/family-day.ts): "Monday, March 1" and "Mon, Mar 1". It adds the year when that isn't the family's current year. It keeps following the device's region, and the header's date uses it too.
2. **The Chores heading.** "Patrick's chores for Monday, March 1", and "Everybody's chores for Monday, March 1" for the whole family. Remove the gray line below it and the strip's "Viewing Patrick", which would say it again. The strip keeps its Family and My chores button.
3. **Short where space is tight.** Below the `md` breakpoint the same heading uses the short date: "Patrick's chores for Mon, Mar 1".
4. **The rest of the new screens follow one rule.** A page that shows one person's things names that person in its heading. A page that shows one day names the day.
   - Tasks: "Everybody's tasks" and "Patrick's tasks". My Task Series: the person's name when it isn't the viewer's own.
   - Money: "Patrick's allowance", in place of "Allowance for Patrick".
   - Dialogs, messages and sentences use the full date: the family review, checking off early, time off, a paid period.
   - Rows, badges, tables, pickers and calendar cells keep the short one.
5. **Leave the old screens alone.** They are frozen, so the family sees this at cutover. The phone app gets it with its PowerSync screens.

**Pass when:**

- At 1280 px and 800 px the Chores heading reads "Patrick's chores for Monday, March 1". At 390 px it reads "Patrick's chores for Mon, Mar 1" and takes at most two lines, for the longest name in the family and in September.
- Changing the person or the day changes the heading, and a screen reader hears one heading, once.
- A day in another year shows its year. A device set to the UK shows "Monday 1 March".
- A contract test fails if a file under `components/sync` or `app/sync` formats a day without the helper, apart from the calendar's own month labels.

## 11. The large families again

Start only when 1 to 10 have passed. Run the Kesslers, the Hayes–Tran family and the Brennans again on empty installs:

- with the same seeds and the same devices;
- entering each household the way the fixes now allow: daily custody jobs with repeating time away, cover choices, "Not today", with the skipped person's turn waiting, and edits from a date;
- driving every write through the screens and reading the database only to check.

Keep the first reports. Add a comparison to the [README](README.md) of what each problem became, with the same measures: form actions, logins, notices, routine steps for absent children, currency picks, pay against the day lists, and corrections.

| Run | Required comparison |
| --- | --- |
| [Kesslers](ohio-homestead/report.md) | Zones 28 each after the sick days. The spring-break pause lands on the right days. No currency pick on a withdrawal. |
| [Hayes–Tran](nsw-blended/report.md) | Entered without every-two-weeks rules. No routine step for an absent child. Liam's time off saves. Balances in whole cents. |
| [Brennans](lancashire-home-ed/report.md) | The pans edit leaves March and early April untouched. Thomas's camp saves late. The cat has a stand-in. 12 forest-school jobs skipped on the birth morning. Lucy paid from £13.40, her raise shared out by days: £11.33 for 208 of 246 weight, or £11.28 for 208 of 247 once Thomas's camp saves. Taps and logins at the tablet, measured with section 9 in place. |

## Delivery and checks

Follow the [7.7C delivery rules](../implementation-plan.md#delivery-and-checks).

- Make one focused commit per finished change. Each schema change gets a forward migration, database types, publication, sync configuration, device schema, write rules and mapping, held together by the contract tests.
- Run `node scripts/migrate/rehearse.mjs` after sections 2, 5, 6, 8 and 9, which add or reshape tables and columns the import fills.
- Per item, run `npm test` and the browser specs for the area in Chromium, Firefox and WebKit. Run the full suite when the queue is done, and for any item that touches the frame, sign-in or the data layer everywhere.

## Implementation log

**Section 10, step 1 · One way to write a day** (December 22, 2026). `dayName(day, 'full' | 'short')` in [family-day.ts](../../../packages/data/src/chores/family-day.ts) writes "Monday, March 1" or "Mon, Mar 1" in the device's region, and adds the year when it isn't the family's current one. A caller passes the family's today, which decides that year. The date in the app's header uses it, so it no longer shows the year or stays American on a device set to another region. Unit tests cover the American, British and German forms, New Year's Eve on both sides of a time zone, and five device zones. The rest of section 10 follows in its own turn.

**Section 1 · Money in the family's currency** (December 22, 2026).

*Main currency.* `useCurrencies()` in the data layer answers which currency is the main one and what a picker offers. The order is a parent's choice, then the money most ledger entries are in (the most recent on a tie), then the device's region, then dollars. Stars and other units are never the main currency. The opening row of an envelope moves nothing, so it isn't counted. Settings has a "Main currency" picker beside the two currency switches, and says it is a suggestion until a parent chooses. Deposits, goals, rewards, the payday unit and the payday page all start from it.

*Forms.* The withdraw, transfer, send and deposit forms are the new app's own copies. A currency is asked for only when an envelope holds more than one. "Into" on the deposit form starts on the default envelope and returns to it after each deposit. Every disabled money button has its reason under it. The forms also refuse more decimal places than the unit has.

*Waiting for a balance.* The server answers a deposit, withdrawal or transfer with the ledger row it wrote. This device waits for that row, which arrives in the same delivery as the balance. Another device's deposit neither starts nor ends the wait.

*Combined.* Lucy's card had no exchange rate for the euros. Granny's typed EUR defined no unit, was counted as money by its three letters, and found no rate, since the test stack had no internet. I established this from the code, and a unit test now reproduces the same balances. The card shows one total only when all of the money converts. Otherwise it lists the balances under "Balance" and names each currency without a rate.

*Precision.* The server keeps every balance at its unit's precision and refuses an amount finer than that. Migration 0019 rounds what is stored. Of the ten balances in the newest export, seven were already exact, one was off by less than a millionth, and two held real fractions of a cent. Four of 38 ledger rows are finer than their unit, so the check of a balance against its ledger allows half of the unit's smallest step. Decimal places follow the published ISO 4217 lists, because browsers disagree about some currencies (the Hungarian forint, for one).

*Simulated Date.* It now shows only with the time machine. The July gate on the time machine had never worked in a browser: Next fills in `process.env.NAME` where it is written out, and the gate passed `process.env` whole, which is empty there. The gate now names each variable. That file is shared, so the live app's next build loses its debug clock button too, unless it is built with `NEXT_PUBLIC_ENABLE_TIME_MACHINE=true`.

*Checks.* In Chromium, Firefox and WebKit, the money, allowance, chore-day and dashboard specs ran 115 tests, and 113 passed on the first run. The two others, both in WebKit, passed when run again. One was the tests' own sign-in helper, which didn't expect the dialog a parent's page opens by itself, and it now does. The other was WebKit taking more than 30 seconds to open a person's database on a second device while the machine was busy. The rules have unit tests, the ledger reads run on a device's database, and the money page itself runs in jsdom over a real local database. All 2,613 unit and contract tests pass, and the import rehearsal passed with migration 0019.

**Section 2 · Pay changes partway through a period** (December 22, 2026).

*The base.* `basePartsOf` in [payday.ts](../../../packages/data/src/chores/payday.ts) splits a period's days by the terms in force on them, and `baseOf` in [settlement.ts](../../../packages/data/src/chores/settlement.ts) adds up what they give in each unit. The device and the server use the same two functions. Lucy's April comes to £13.40, and 208 of 246 weight pays £11.33. A change of unit gives a share in both, and a parent's own amount for the period is typed in the newer one.

*Storage.* Migration 0020 replaces three columns with `base_parts`. The plan named two. `allowance_amount` had to go as well, because one amount can't hold a base in two units, and the parts already say it. Each existing settlement becomes one part over its whole period, and its base comes to exactly what it did. The table's rule that a settlement records what it was worked out from named the old column, so Postgres would have dropped the rule with it. The migration puts it back in terms of `base_parts`.

*Periods already paid.* A change of terms is offered as one correction, labeled "Allowance changed from Sat, Apr 10". A period paid under the old rule is not reopened just because the rule is new: only a newer version of the terms does that.

*Screens.* Payday shows "9 days at £12.00 · 21 days at £14.00" under the chore share and in a correction. The member's page shows it for the period they are in, and the terms form shows what a new amount would do before it is saved.

*A raise saved from the form.* The browser test found what the unit tests hadn't. The schedule form writes a monthly rule back with `INTERVAL=1` added, which means the same thing. The app took that for a new schedule and cut the month into two part-periods, so an imported family's first raise would have done the same. Rules are now compared by what they mean.

*Checks.* Unit tests cover weekly, every-two-weeks and monthly periods, a base gained or given up, a change of unit and two changes in one period. Against Postgres, one correction survives a repeated request and a second device, and migration 0020 keeps the base of settlements made before it. The import rehearsal passed with 0020. The money and payday specs, Lucy's raise among them, passed in Chromium, Firefox and WebKit: 48 tests in 4.2 minutes.

*WebKit's speed.* The section 1 run took 19 minutes, and two WebKit tests timed out. WebKit was running its last optimizing compiler over the whole SQLite engine for every page a test opened, using most of the Mac's cores. The specs now switch that compiler off: the payday specs take 3 to 5 seconds each in WebKit instead of 10 to 25. `SYNC_E2E_FULL_WEBKIT=1` leaves it on. Whether an iPhone or iPad pays the same cost at each start hasn't been measured, and the roadmap has a step for it.

**Section 3 · The chore form and the lists of chores** (December 22, 2026).

*Pauses.* [pause.ts](../../../packages/data/src/chores/pause.ts) works in the family's days throughout: starting a pause, ending one early, ending a chore, and saying whether a chore is paused on a day. The old code was out by a day west of UTC in more places than the bounded pause the Kesslers met. An open-ended pause and "End chore" both stopped a day early, and a chore's paused status was read a day behind. All of these are right on the new screens. The old ones are frozen and keep the fault until cutover.

*Search.* The plan assumed All chores had a search box. It had only filters, so this adds one.

*The first-due warning* now needs a gap of a week. The Hayes–Trans' 11 cases give the two useful warnings.

*Same titles.* [same-title.ts](../../../components/sync/chores/same-title.ts) writes the second line in all four lists. When the people and days match too, it adds the time of day.

*Duplicate.* The copy leaves the original's row in the database unchanged, which the browser test checks.

*Checks.* Unit tests cover the four time zones, the 11 cases, the custody job, and both families' same-title jobs. The chore, chore setup and routine specs passed in Chromium, Firefox and WebKit: 67 tests in 4.4 minutes. Two more are skipped in WebKit, as before, because Playwright's WebKit can't load a page offline or keep a secure cookie over plain HTTP.

**Section 4 · The day list on phones and in big families** (December 22, 2026).

*The three pills.* Each had its own cause.

- **The hens, "in 10m".** This was March 14, the day the clocks went forward. The countdown's plan added elapsed hours to midnight, so on that day everything in it was an hour out. It now reads the clock on the wall, which also corrects the countdown page itself on the two days a year the clocks change.
- **Babysitting, "+10m over".** The day list planned a won job for everyone who could have taken it. It now uses the data layer's own rule, which leaves it to the winner.
- **The goats, "in 11h 30m".** The pill still held 7:30 PM from the evening before. The walkthrough's clock jumped to morning and the picture was taken before the pill's next one-second update. A real phone would have shown it for at most a second after waking. Pills now read the clock every time they are drawn.

*A fourth cause, found on the way.* Checking off one job starts the plan's next one. When that is done hours late, the next job's pill counted toward the evening although its own window had closed in the morning. A pill is now held to its job's window: it is over only after the deadline, and never "in" anything once the deadline has passed. A job with no deadline ("After 6:30 PM") loses its pill an hour after its planned time, because it can still be done.

*Late, Now and Upcoming* used to be worked out when the page loaded or something changed. They now follow the clock.

*A done job* stays where it is while its time lasts, so a row doesn't move from under a finger.

*Rows on a phone.* The day strip used to open over the list, at a fixed distance from the top. It now opens in the page, under the day's name.

*A day already paid.* The notice also covers "Mark together", and says so differently when the period was skipped, because a skipped period stays closed until a parent opens it. Chores with no weight and no reward say nothing.

*Shared parts copied.* The sidebar's member row and the pop-up messages have their own copies on the new screens, for "XP today" and for a name on the button that closes a message.

*Checks.* The browser test's big day has 65 jobs for eight children. At 390 px nothing reaches past the screen's edge and every button has a name. The day list, chore, routine, countdown, task series and dashboard specs passed in Chromium, Firefox and WebKit (109 passed, 2 skipped in WebKit), and so did every unit test.

**Section 5 · Edits from a date** (December 22, 2026). The work changed how versions are stored, and steps 1, 2, 4 and 5 above now say how. What the app does is as planned.

*Storage.* Copying a parent's change into every later version would have needed both devices to agree on which later versions there were. A version now holds only what changed on its day, and reading a day puts them together. An edit writes one row, and two devices that change different things about the same job from the same day both keep their change.

*The Brennans.* Replaying their walkthrough from its own records gives the numbers above to the penny: Anna 69 of 103 (£16.08), Grace 254 of 305 (£18.32), Patrick 124 of 217 (£13.71). No day before April 18 differs from the list they saw that morning, and March offers no correction. Dated March 15, the same edit offers three: Anna −£0.79, Patrick +£0.87 and Grace −£0.48.

*Work already done still counts.* When a past day's job moves to someone else, whoever did it keeps the credit, as before. A child whose finished work moves away can therefore come out above 100%, and is offered the difference. The form shows the days before saving, and a parent can skip the correction.

*Pauses and ends.* A pause with no end, and "End chore", used to cut the repeat rule short and keep the old finish beside it. Neither touches the rule now. An end is a version, so "End scheduled" has its own label on the list of all chores, where it used to read "Pause scheduled". The import and the migration give each cut rule its finish back.

*Rotations.* Adding or removing someone used to reset a rotation to the family's order. It now keeps the order that was set, with a new person at the end.

*Deleted jobs.* Deleting an old job no longer takes back pay for a period already settled.

*What is left.* If two parents, both offline, change one job's repeat from the same day and one of them makes it a one-time job, the other's repeat rule stays. Either can set it again.

*Checks.* The import rehearsal passed on the latest export: 40 chores became 40 versions. A test converts chores in the old shape, with every kind of pause and end. Tests cover a weight change from a date, two devices editing one job, an edit saved offline, stopping and restarting a job, and corrections paid by the server. Two new browser tests hand a job over from a day with no network, and move a day in a paid week and put it right at payday. They passed with the chore, day list, allowance, routine, task series, countdown and dashboard specs in Chromium, Firefox and WebKit (151 passed, 2 skipped in WebKit, as before). Looking for changed jobs across three years of weekly settlements (40 jobs, five children) took 0.1 to 0.35 seconds on David's Mac; it has not been timed on a phone.

**Section 6 · Time off that covers only the days off** (December 22, 2026). Steps 1 and 5 and one of the checks above were corrected as it was built.

*The rule changed for time off already entered.* It was entered when an absence moved every later turn. The migration makes each group one time off with "Next in the rotation", so it now moves only its own days, and turns after it go back to where they would have been. This matters on staging alone: the live app has no time off to import.

*Every job, or some.* With everything checked, a time off also covers jobs added later. Unchecking one makes it a time off from the jobs still checked, and a later job is not part of it.

*Days already over.* Whoever did a job while the person was away keeps the day and the credit. A day nobody did is nobody's, because handing it to a sibling a week later would only lower their pay. A parent can still pass those days on. Editing a time off leaves days already over as they were, and removing it puts everything back.

*When a stand-in is away too,* the job goes by the cover on the stand-in's own time off. If that leads nowhere, the day has no one, and parents see the line.

*Owed turns* start from the day the option is switched on, so switching it on never moves a day already over. A weekly or monthly turn covered whole is paid back with a whole one, and anything less is paid back a day at a time.

*The three families, replayed from their own records.*

| | Before | Now |
| --- | --- | --- |
| Kesslers, zone weight March 15–31 | 60 / 52 / 0 / 0 | 28 each; no day outside the dates moves |
| Brennans, the pans after Anna's exams | one place out for 30 days | back in their order on March 20 |
| Brennans, Peter's cat | on no one's list for 7 days | the stand-in's for 7 days, weight 7 |
| Brennans, Thomas's camp entered on Sunday | refused three times | £10.95 → £11.51, with all 52 of his siblings' checkoffs kept |

*The 58p.* The report's £11.53 also left out Friday evening's jobs. Time off is for whole days, so a camp that starts on Friday evening is entered from Friday (£11.69) or from Saturday (£11.51).

*Two results to know about.* In the Kesslers' three sick days, 6 jobs have no one free, because three or four of the four children on a rotation were away at once. And Francis and Lucy each gain 1 weight from Thomas's camp, on the Sunday it was entered, because that day was not over.

*Checks.* The import rehearsal passed on the latest export. Tests cover everyone away, a block holder leaving and returning, overlapping time off, a stand-in who is away, turns owed, a change to the job inside the dates, removing a time off, two devices, no network, a member who leaves the family, and corrections after payday. A test converts time off in the old shape. The new browser test enters time off with no network, finds the day with no one, names a stand-in and checks the job off as them. It found two faults the component tests had missed, both fixed: reopening a time off for chosen jobs ignored a new choice of who takes the turns, and the details of a chore that time off took off the list came back open with it. The chore, day list, allowance, routine, task series, countdown, dashboard and calendar specs passed in Chromium, Firefox and WebKit.

**Section 7 · Repeating time off** (December 22, 2026). Step 1 gained the afternoon changeover and "Stop from today" as it was built.

*Which days are off* is worked out in one place, [away.ts](../../../packages/data/src/chores/away.ts), and the day list, routines, pay, XP, calendar, dashboard and countdown all read it through the same assignments as before. A repeat is one row, however many years it runs. Nothing is written for the weeks ahead.

*The afternoon changeover* was not in the plan. The Hayes–Tran children change over at 3:30, so whole days alone would have been wrong on every changeover morning. A job counts as the morning's when its window or time ends by noon, or when it is timed against another job or marker that does. A job at any time of day goes by the day itself.

*The form.* "Repeats" sits under the dates. It starts at a week away, with nobody to cover the jobs only that person does. "Only here on some days" shows a button for each day of the cycle. The preview shows the days up to the end of the first cycle and says the same follows. Someone can stand in unless their own repeating time away ever falls on the same days.

*Changing the weeks of one already repeating* changes the weeks behind it too, and the form says so. To change only what is ahead, stop it from today and add a new one.

*The Hayes–Tran family, entered again.* Their first 53 jobs become 47, all of them plain daily or weekly jobs, with five children's repeating time away. The second set of jobs that Jack and Josh had for the other weeks is gone: they are stand-ins instead. Three repeats for a single job keep Jack's mopping, and Jack's and Josh's paid mowing, to the weeks those belong in.

| | Result |
| --- | --- |
| Day lists the same as the family meant them, by who is in the house | 42 of 42 days, 765 job-days |
| Routine steps for a child who was not there | 0 |
| Jack's weight in each two-week period | 106, as the family meant |
| Every other child's weight in each period | as the family meant |

*What that comparison leaves out.* It follows their usual pattern: the jobs they began with, and none of what came up along the way, such as sick days, the Easter visit, a swapped Wednesday and the school holidays. School breaks are in the [idea backlog](../../organized-aspirational-features.md#chores-scheduling-and-chore-views).

*What is left.* A repeat has no exceptions. A child who is home for a day in the middle of an away week cannot be given that one day back without stopping the repeat and starting it again.


*Checks.* The import rehearsal passed on the latest export. Tests cover weekly to four-weekly repeats, visits, the last day, a restart, the afternoon changeover with jobs timed against others, overlaps between two people away, stopping from a day, two devices, no network, old time off carried through the migration, and pay. The new browser test enters an every-other-week absence in Settings and finds it on the day list, in the job form, in the login picker and two weeks on. It passed with the chore, chore setup, day list, allowance, routine, task series, countdown, dashboard, calendar and first-parent specs in Chromium, Firefox and WebKit (163 passed, 2 skipped in WebKit, as before), and so did all 2,819 unit, component and integration tests. The Hayes–Tran comparison above is a calculation from the walkthrough's own data, not a run through the screens; that is section 11's.

**Section 8 · Not today** (December 22, 2026). The menu says "Skip chores…", since the app calls them chores, and undoing is "Put back".

*Which days are off.* A skip is a row of its own in `chore_skips`, keyed by the chore and the day. Every list, sum and countdown reads due days from one function, and that function now leaves skipped days out. Nothing else had to learn about skips, pay included.

*The turn that waits* is part of the walk through a chore's turns in [turns.ts](../../../packages/data/src/chores/turns.ts). A turn whose every day is skipped joins a line. The next turn that begins after both the skipped day and the day of entry goes to the first person in the line, and the usual order carries on after it. When a chore is changed so that its turns begin again, whoever is waiting comes along.

*The menu* sits beside "Add Chore" for parents, and works on the day on the screen, past or ahead. The dialog lists each routine with its steps, then the other chores, and finds them by title, person or routine. "Day off for…" opens the time off dialog for that person and day.

*What the family sees.* The plan did not say how a skipped chore should look. A line above the list says "3 chores are off today · Good Friday". It opens to show each one, whose it was and whose turn waits. Everyone sees it, and only a parent can put a chore back.

*The walkthroughs' own cases, worked out from their data.* The Brennans' 12 forest-school jobs are four chores in the dialog, because five children share two of them. Skipping them gives the six children back £0.44 before rounding, which is £0.43 once each child's share is rounded to the penny. The Hayes–Trans' five lunch and lunchbox jobs on Good Friday are three chores, which a search for "lunch" brings up together. Their school routine is one checkbox.

*What is left.*

- If a child checks a chore off on a device that has not yet heard it was skipped, both are kept. The child is still credited for it, on top of what they were given to do. The line above the list says they had already done it, and a parent can put the chore back.
- If two parents skip the same chore on different days while one of them is offline, the entry that arrives last counts. The turn that waits can then move by a day or more.

*Found on the way.* Checking off a chore just after changing the day could say that an unpaid day was already paid. The page was still holding the last day's answer. It came with section 4, and WebKit's browser test showed it about one time in four. The page now asks when the chore is recorded.

*Checks.* All 2,878 unit, component and integration tests pass, and the type check is clean. In 120 made-up histories of skips, no turn already past changed hands. The import rehearsal passes with the new table. Ten browser specs ran in Chromium, Firefox and WebKit, with one failure in Firefox and one in WebKit. WebKit's was the notice above, now fixed. Firefox's was a calendar dialog that had not closed in time while the computer was busy, and it passed four times out of four when repeated. The new browser test, which skips two chores with no network, passed eight times in each browser.

**Section 9 · Checking off chores with nobody logged in** (December 22, 2026).

*Whose device it is.* [login-rule.ts](../../../packages/data/src/session/login-rule.ts) is the one function that reads "Remember me". It says whom the device rests on next and how long the login lasts, and the two times are constants beside it. The login itself keeps when it began and how long it lasts, so a parent who steps in on a child's remembered iPad no longer changes anything for the child. A staging device whose old "Remember me" was on keeps its person.

*The person picked* is kept by the session manager, on the device alone. Picking is instant because it opens no database and asks nothing of the server. Every tab of the browser follows it.

*Asking at the chore.* A chore, a routine step, a task, a countdown's Start and its Done all ask the same question in the same place in the code ([CheckingOff.tsx](../../../components/sync/auth/CheckingOff.tsx)), and carry on once they have an answer. Tapping the chore again puts the names away.

*What the write rules let the shared session do* is what step 8 lists, and only for the four kinds of history entry a checkoff makes. An entry that names nobody is refused.

*Added while building:*

- **Another day's chores ask for a login.** The plan said a name is for today's chores. Tapping one on another day opens the login dialog.
- **Up-for-grabs chores outline nobody** in the names, because they are not anyone's yet.
- **Messages asks for a login** when nobody is logged in. It used to show an empty inbox.
- **The strip keeps "Family" and "My chores"** for whoever is logged in. The mockup had left that button out.
- **The heading says whose day it is,** "Eli's chores for Monday, November 2", since the strip no longer says "Viewing Eli". This is steps 2 and 3 of section 10.
- **A task's own fields start again for the next child,** as its saved drafts do. Someone who types first and picks their name after keeps what they typed.

*Found on the way.* Logging out with no network failed in WebKit. Going back to the shared view opened its database again, and that loads PowerSync's worker from the server. The database now stays open, without syncing, while someone is logged in over it. Logging out then needs nothing from the network in any browser. A parent stepping out of a child's device goes back the same way.

*What is left.* A countdown step with no set time never runs over, so it keeps its child logged in until they stop it or the day ends. The phone app's new session screen still passes the old "shared device" choice, and needs "Remember me" in its place.

*Checks.* Type check clean. 1,351 unit and contract tests, 505 screen tests, 176 data tests and 910 server tests passed, and the rehearsal of the import with migration 0025 passed every check. All 77 browser tests ran in each browser: Chromium passed 77, Firefox 75, and WebKit 74 with its two expected offline skips. The three failures were two mistakes in the tests: the phone width check counted the names' sideways line as off the screen, and the login helper clicked behind a menu that was already open. Both are fixed, and those tests passed twice in each browser. Not measured: how a sleeping iPad wakes, and logging out with no network in Safari itself.

**Section 10 · Headings that say whose and when** (December 22, 2026).

*One way to write a day.* `dayName` has four companions in [family-day.ts](../../../packages/data/src/chores/family-day.ts): `daySpanName` for a run of days ("Mon, Mar 1 to Sun, Mar 28"), `weekdayName` for a weekday alone, and `momentDayName` and `momentName` for when something happened, with its time in the second. `formatDay`, which took any options, is no longer offered to screens. A contract test ([day-names.contract.node.test.ts](../../../test/contracts/day-names.contract.node.test.ts)) reads every file under `components/sync` and `app/sync` and fails on one that writes a date any other way. Only a calendar's own month labels are let through.

*Headings.* Chores names the person and the day (built with section 9). Tasks reads "Everybody's tasks" and "Patrick's tasks". Money reads "Patrick's allowance". My Task Series keeps that name for the viewer's own, and is headed "Patrick's task series" for someone else's.

*Full or short.* Sentences, dialogs and messages spell the day out: a paid period, the family review, checking off early, a pause, a job with no one on it. Rows, badges, tables and pickers are short, and they now carry the weekday.

*Found on the way:*

- **Dates that were not written for people.** Several places showed the stored form, such as "2026-11-16 – 2026-11-22": checking off early, the family review, clearing a marker, skipping or paying a period, and the calendar's date filter.
- **A day early, west of UTC.** An event that lasts all day showed the day before on the dashboard, and was "today" a day early. So did a task series' planned finish.
- "1 member are assigned on this date" in a chore's details.

*What is left.* A deposit's own description in the ledger still says "period ending 2026-11-08". The server writes it once for every device, so it cannot follow a device's region.

*Checks.* Type check clean. 1,359 unit and contract tests, 505 screen tests, 176 data tests and 910 server tests passed. All 81 browser tests ran in each browser: Chromium and Firefox passed 81, and WebKit passed 79 with its two expected offline skips. A contract test fails if a new screen writes a date in a form of its own.

**Section 11 · The large families again** (December 22, 2026). The comparison is in the [README](README.md#the-same-families-after-the-fixes). Every item in the table above was met.

*How they were run.* A second driver under `.migration/big-families/second/`, outside the repository, entered and lived all three households through the screens on a production build. The family's days were worked out apart from the app, from what was entered: time off, covers, skips and turns. That was compared with the family list on all 141 mornings, and nothing was missing or extra. Every payout matched the day lists it was drawn from, 70 of 70.

*Lucy's £11.33.* The plan took her weight from a month in which Thomas's camp could not be entered. It now can, and it passes her the dishwasher on the Sunday it was entered, as section 6 said it would. She is paid £11.28 for 208 of 247. The table above says so now.

*Faults the runs found, both fixed:*

- **Undo was refused with nobody logged in.** The server asked who was undoing and got nobody, though the entry names the person picked. It now takes the name from the entry, and still refuses anyone but the person who did it.
- **A second tab could keep showing someone who had logged out.** The tab was told of the change before the browser let it read the change. It read the old value in 16 of 400 tries in WebKit, 1 in 400 in Firefox and none in Chromium. Tabs now follow the browser's own storage event, which comes once the new value can be read.

*One thing about looks, fixed.* On a screen the width of an iPad, a routine step's name was cut short when four or more people stood beside it. The people now take the next line when they don't fit, as they already did on a phone.

*Left for David:*

- **A routine step has no time of day.** *(Built on December 23, 2026: see 7.7D.12 below.)* Time away that ends in the afternoon covers the morning's jobs on the day of return. A step typed into the routine editor has no time, so "School morning" isn't known to be the morning's. Giving four steps a time took 20 form actions in the chore form, and nothing suggests doing it. A time of day beside "who" and "days" in the routine editor would settle it.
- **Repeating time away takes no exceptions.** For a holiday week, a visit has to be ended and entered again, 16 actions a child.
- **When a login on a shared device ends, the day shows for about a sixth of a second as it was before that login.** The shared view's own copy doesn't sync while someone is logged in. With no network, it stays behind until the connection is back.

*Checks.* Type check clean. 1,359 unit and contract tests, 506 screen tests, 178 data tests and 910 server tests passed. The full browser suite ran twice in Chromium, Firefox and WebKit side by side. The last run was on the finished build: Chromium and Firefox passed all 81, and WebKit passed 78 with its two expected offline skips and one failure, a page that never got an answer from the server. In the run before, one test in each browser failed within the same 17 seconds, waiting for something to be saved. None of these four could be made to fail again: the three passed 8 times and the fourth 10 times in every browser. What caused them is not known. The new test for step names fails on the old layout and passes on the new one, in all three browsers. Not checked: any of this on a real iPad or iPhone.

**7.7D.12 · A time of day for routine steps** (December 23, 2026). The first of the three things section 11 left for David. He saw a mockup of the routine editor, and decided that a routine's countdown may start before its steps' time of day.

*In the editor.* "Time of day" stands under "Who" and "Days" in New steps. It offers Anytime and the household's named windows, and starts on Anytime. Like the other two, it goes to every step typed there when the routine is saved, and leaves chores that were there already alone. An exact time is still set in the chore form. A step set for a window that ends by noon now counts as the morning's when somebody comes back in the afternoon.

*In the countdown.* A step set for a named window, or between two times, can begin early when its routine is run. A school morning started at 6:45 used to find every step locked until 7:00. The deadline stays, so the countdown still warns when a step would finish after its window. This applies to steps that had such a time before, too.

- A step timed "after" a time, a marker or a chore outside the routine still waits. That is how a parent says "not before", as for a dose at eight. David confirmed this for a step timed after a time on December 25, 2026: a pill set for after 8:00 waits until 8:00, and the countdown goes on to the next step meanwhile.
- The same chore run by itself, from the day's own queue, still waits for its window.
- Only the new app changed. The live app and the phone's countdown count with `shared-core`, which is as it was.

*The mockup was wrong in one line.* It said the steps "show as late" after the window. A step folded into its routine has no Late mark in the day list. The countdown is what says so, and the line under the choices now says that.

*Found on the way, fixed.* On a phone, typing one step made the whole routine editor wider than the screen, so its right edge was cut off, Create routine included. A typed step's buttons now take the next line there. On an iPad or a laptop the rows are as they were.

*Checks.* Type check clean. 1,364 unit and contract tests, 507 screen tests, 179 data tests and 910 server tests passed. The routine, countdown and day-list browser specs passed in Chromium, Firefox and WebKit, 9 in each. The new one makes a school morning, checks that the editor fits 390 px, and has a child start it at 6:45. The full browser suite was not run again for this, and nor were the three families. Not checked: any of this on a real iPad or iPhone.
