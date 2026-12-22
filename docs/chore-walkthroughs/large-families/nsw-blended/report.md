# The Hayes–Tran family · six weeks on PowerSync

> Kept as a record of the run. The wording is partly British or Australian; new writing in this project uses American English.

[Scenario and sources](scenario.md) · [Fortnightly pay, checked](evidence/hayes-tran-fortnight-check.csv) · [Ledger](evidence/hayes-tran-ledger.csv) · [Closing balances](evidence/hayes-tran-balances.csv)

**The money was right. The calendar was the hard part.** All 18 child-fortnights matched the jobs the day lists showed, weight for weight. The one correction, $1.06 for a dog walk ticked after its fortnight was paid, was exact to the cent. The day list carried 5 to 29 jobs and up to 40 routine steps a day, for a house that held 5, 7, 8 or 10 people depending on the day. Four things would trouble this family in real life:

1. **Custody weeks.** "Every 2 weeks" counts in Monday-to-Sunday weeks, so a Friday-to-Friday custody week cannot be entered as one job. Bec's first entry was wrong on the first morning and on the first Monday. Fixing it took 373 form actions and 16 extra jobs. Sam's fix, typing a rule with `WKST=FR`, worked first time, but no parent would know to do it.
2. **Covering a child who is out.** Time off cannot hand a job to a brother or sister who was not already on it. It marks the job "Uncovered · nobody owes this". A sibling's honest tick then blocked Liam's six weeks of time off altogether.
3. **Routines.** They do not know who is in the house. Up to 32 routine steps a day stayed open for children who were at their other parent's.
4. **Money in Australian dollars.** It works, but three screens start in US dollars or leave AUD out. Fractions of a cent stored in balances stopped Jack from withdrawing the whole of his Spend.

## How it was run

- **A fresh install.** The PowerSync build ran on the local test stack: Postgres and the sync service in Docker, the app on port 3210, starting from zero.
- **Seven devices, each a separate browser with its own local database, syncing through the service:**
  - Bec's laptop (1440×1000).
  - Five phones (390×844): Bec, Chloe, Jack, Liam and Mia.
  - The kitchen iPad (820×1180), used by Ruby, Ollie, Sam and Josh.

  Every clock ran in Australia/Sydney, through the end of daylight saving.
- **Everything through the screens.** Every member, job, tick, time off, envelope, deposit and payment was entered by clicking and typing. The database was only read, to check.
- **Behaviour from fixed rates.** Whether each child did a job, and whether they ticked it, came from the seeded rates in the [scenario](scenario.md#the-six-weeks-as-planned). Nobody did a job in a house they were not in.
- **Two independent checks:**
  - A presence model, written from the custody pattern, predicted every day's list. It knows who is home at what time, and which jobs fall in Bec's weeks.
  - At each payday the driver read the 14 day lists for the fortnight. It summed each child's assigned and done weight from what the screens showed, and compared the sums with what the app paid.
- **Measured and inferred are kept apart.** Counts, amounts and what screens showed are measured. Anything about how long a person would take, or how they would feel, is marked as inferred.

## Setup night · 4 March

Bec created the household, nine other people, the time zone, a fortnightly payday, six allowance terms, 53 jobs and two routines.

| Step | Measured |
|---|---|
| Members, zone, payday, terms | 66 actions |
| Time zone | Saved first time |
| Family payday ([screenshot](evidence/setup-payday.png)) | Every 2 weeks on Friday from 5 March, paid 1 day after the fortnight ends |
| 53 jobs through the chore form | 781 form actions, 14.7 a job |
| "It starts …, but this repeat first falls on …" warnings | 9, of which 2 caught a real mistake |
| Choosing AUD as a paid extra's currency | 3 of 3 needed a workaround |
| Two routines | Saved with Bec on every step, as in the first walkthrough |

- **The first-due line is good.** Under the repeat settings, the form shows "First due Fri, 16 Apr · then Sat, 17 Apr" ([screenshot](evidence/custody-form-preview.png)). It answers the question a parent actually has.
- **The warning is too eager.** It fired for every weekend job that started on a Friday, such as "It starts Fri, 5 Mar, but this repeat first falls on Sat, 6 Mar". That is what a weekend job is meant to do. It also fired twice where it mattered: Ruby's reading and swim bag would have started in the wrong week, on 15 March instead of 8 March. With 7 false alarms in 9, a parent learns to ignore it.
- **The reward currency list has no AUD.** The "Up for grabs" currency picker lists USD and the currencies already in use. Typing AUD shows "No unit found." ([screenshot](evidence/reward-currency-no-aud.png)), and Enter does not take it. Closing the picker with Escape kept the typed code, so the job saved in AUD.
- **Inferred:** at 3 seconds an action, setup is about 40 minutes of form filling, before the custody repair.

## The custody pattern · 5 to 8 March, and the main finding

Bec entered "Bec's weeks" the way the form invites: Repeat "Every 2 weeks", the days ticked, starting Friday 5 March. The form accepted it without a warning. The app's weeks start on Monday, though, so every 2 weeks means alternate Monday-to-Sunday weeks. Measured with the app's own schedule code, a daily job starting on 5 March falls on 5–7 March, 15–21 March and 29 March to 4 April. Bec's weeks are 5–11 March, 19–25 March and 2–8 April.

**Measured on the screens:**
- **Friday 5 March, 7:30 a.m.** Ruby's iPad listed her lunch and the dishwasher ([screenshot](evidence/first-morning-ipad.png)). She was at her dad's until after school. Chloe and Liam had lunch jobs too, and Jack's other-week dishwasher job was missing.
- **Monday 8 March, 6 a.m.** 12 jobs were missing from the day list, including lunches, lunchboxes, the dishwasher, the dog's dinner and walk, clearing the table and guitar. Ruby's iPad showed two jobs and the routines ([screenshot](evidence/monday-missing-ipad.png)).
- **Without a fix:** from 15 March the house would have shown Bec's children's jobs in the week they were away, and nothing in the week they were home.

**The fix that evening (measured):**
- **18 jobs were wrong:** 13 for Bec's weeks and 5 for the other weeks.
- **Sam fixed one by typing a rule.** He opened "Clear the table and wipe the benches" and chose Custom RRULE. He typed `FREQ=WEEKLY;INTERVAL=2;WKST=FR;BYDAY=MO,TU,WE,TH,FR,SA,SU`. It saved, the schedule matched Bec's weeks, and the job reopened with the rule intact ([screenshot](evidence/custody-rrule-reopened.png)). On All chores, though, its summary reads "Custom RRULE string (advanced)" where every other job says something like "Every 2 weeks on Monday".
- **Bec split the other 17 in two:**
  - One job for the Friday-to-Sunday days, every 2 weeks from 5 March.
  - One for Monday to Friday morning, every 2 weeks from 8 March. The children leave from school on Friday, so morning jobs belong to the week that is ending.
- **The cost:** 16 new jobs and 373 form actions between them. Then 12 jobs appeared for that day, and Bec ticked the 11 the children had done.
- **What changing the days took:** a saved every-2-weeks job reopens as "Every 2 weeks" with its days hidden ([screenshot](evidence/split-chore-reopened.png)). Bec had to choose Custom, interval 2, unit week, then the days again.
- **Jobs she could not find:** 5 of Jack's other-week jobs, entered on setup night to start on 12 March, were hidden on All chores under "Starts later (17)". She looked for them under Active first.
- **The warning:** it fired twice more during the fix, both times for days that were right.
- **After the fix:** from 9 March, every day's list matched the presence model, apart from the public holidays (below).

**Inferred:**
- A parent who does not know iCalendar would not find the `WKST` route.
- Splitting every job in two doubles the list on All chores. It also doubles each job in the time-off dialog (below).
- What this family needs is a "custody week" or "household week starts on" setting, or a pattern ("Bec's weeks") that a job can follow. The day list would then follow it.
- A Friday changeover also splits the day itself: Friday morning belongs to the week that is ending and Friday evening to the week that is starting. A per-job "which half of changeover day" choice, or a changeover time, would cover it.

## A day in the house

| Day | Jobs on the list | Routine steps |
|---|---:|---:|
| Bec's-week Monday, 22 March | 25: Ruby 6, Jack 5, Liam 5, two each for Chloe, Mia, Ollie and Harper, Josh 1 | 40 |
| Other-week Monday, 15 March | 11: Jack 7, Josh 2, Harper 2 | 40, 32 of them for children who were away |
| Other-week Saturday, 27 March | 13: Jack 7, Josh 4, Harper 2 | 20 |
| Bec's-week Saturday, 3 April | 24: Ruby 8, Chloe 4, Jack 3, Josh 3 and five more | 20 |
| Thursday 18 March, Jack sick | 5, with 7 "Uncovered" notices | 40 |

Over 42 days the lists held 5 to 29 jobs, 18.1 on average. Jack, who lives here full time, had 7 jobs on the other-week days above and 3 to 5 on Bec's-week days. That is the "full-time children carry more when the house empties" rule the scenario set out.

| Measured, 5 March to 15 April | |
|---|---:|
| Job rows / done / ticked by the child or a sibling / ticked by Bec in a review | 764 / 579 / 498 / 32 |
| Marked not done in a review | 36 |
| Done but never recorded | 86, worth $44.62 of pay |
| Children's routine step rows / for a child who was away | 1,152 / 628 |
| Ticks: kitchen iPad / Bec's phone / Jack / Liam / Mia / Chloe / laptop | 294 / 216 / 138 / 126 / 91 / 37 / 69 |
| Sign-in changes on the iPad | 80 |

- **Routines.** The two routines folded the steps into two rows with progress, which kept the iPad usable. They did not know who was home. On an other-week Monday ([screenshot](evidence/b-week-routines.png)) "School morning 2/20" and "Bedtime 4/20" counted Liam, Mia, Ruby and Ollie, none of whom were in the house, and Bec. On Jack's sick day the expanded Bedtime row showed chips for Bec, Liam, Mia, Ruby and Ollie on every step ([screenshot](evidence/jack-sick-uncovered.png)); only Bec was home. The steps carry no pay, so the cost is noise, not money. Every day the iPad said the evening was a fifth done.
- **"Done but never recorded" is mostly Jack (41) and lunchboxes.** 81 of the 86 are jobs a child did and nobody ticked, including Bec's reviews. The other 5 are the driver's own error on Easter Sunday (see below). Jack's share is worth $17.40 over the six weeks, Chloe's $13.25.
- **Inferred:** a child who ticks three times out of four loses about a quarter of their pay. The app is right to pay only for what is recorded. A family this size needs the review to show the gaps, not just the days.

## The six weeks

### Jack's gastro · 18 and 19 March

Bec entered time off for Jack, Thursday to Saturday, ticking 13 jobs ([screenshot](evidence/timeoff-jack.png)). The dialog previewed each day's effect. Every one of Jack's jobs is his alone, so each read "Jack → Uncovered · nobody owes this".

- **Measured:** on Thursday the day list carried 7 notices of the form "Uncovered · Feed the dog (morning) · Everyone is away. No weight assigned." His pay was right: none of those jobs counted against him.
- **Inferred:** the dog still needed feeding. The notice tells Bec this but gives her no way to say "Ruby, Thursday and Friday". Writing a one-off job for each one is what she would have to do.

### A tick after payday · 21 March

Bec ticked Liam's "Walk the dog" for Friday 5 March, which he had done and not ticked, two days after that fortnight was paid.

- **Measured:** no notice at the time ([screenshot](evidence/late-tick.png)).
- **Measured:** at the next payday the queue listed "Liam · 2 periods · Correction · Fixed rewards · $23.56". The correction read "Walk the dog, Fri, 5 Mar: done after it was settled +2 weight", 28 of 45 weight, "Difference $1.06" ([screenshot](evidence/correction-2027-04-02.png)). That is exactly $24 × 2 ÷ 45.

### Liam's wrist · 23 March to 4 May

On Tuesday afternoon Liam broke his wrist and was at the hospital until ten. Jack loaded the dishwasher, which was Liam's job that night, and ticked it on his phone.

- **Measured, Wednesday morning.** Bec entered six weeks' time off for Liam's dog walks, dishwasher, bathroom, folding and guitar ([screenshot](evidence/timeoff-liam-wrist.png)).
  - The preview's first row, "Tue, 23 Mar · Load the dishwasher after dinner", read "Review the existing checkoff before changing this turn".
  - "Save time off" stayed grey.
  - The dialog cannot start the time off a day later for that one job. Its only options are to un-tick Jack's honest tick or to change the first day off for everything.
- **What the driver did.** It left the time off unsaved and added the cover jobs: Ruby to walk the dog, Jack the dishwasher on two more nights, Chloe the bathroom.
  - Liam kept his own jobs on Wednesday and Thursday, and the simulation had him tick the walk, the folding and guitar on Wednesday. With his wrist in plaster that is not realistic. It is recorded here as a gap in the simulation.
  - Ruby's new walk and Liam's old one were both on the list that day, and both were done ([screenshot](evidence/wrist-day-after.png)).
  - Liam then went to his dad's for a week.
- **Measured, 1 April.** In her review Bec saw Liam still listed and entered the time off again, from 2 April. It saved ([screenshot](evidence/timeoff-liam-again.png)).
- **Measured, every day of Liam's next week.** One to three notices: "Uncovered · Load the dishwasher after dinner · Everyone is away. No weight assigned." Ruby and Jack were doing those jobs, under the separate jobs Bec had made for them. The app could not know they were the same.
  - In all, 33 notices on 13 days.
  - None can be dismissed.

**Inferred:** time off works well for a turn in a rotation. For a job one child owns, a family's real move is "someone else does it for a while". The dialog could offer "give these to …" with a person and dates. That would also clear the notices.

### Chloe's extra shift · 22 March

Time off for her Monday cooking and dishwasher saved ([screenshot](evidence/timeoff-chloe-shift.png)). Bec made a one-off "Cook dinner (swap with Chloe)" for Jack. Jack was not on Chloe's job, so this too was a new job rather than a handover.

### Mia and Ollie's Wednesday moves · 24 and 25 March

Time off for their Wednesday jobs saved ([screenshot](evidence/timeoff-mia-wednesday.png)). Nothing in the app said they were here on Thursday night instead. Their regular Thursday-morning lunch job was right by chance.

### Easter · 26 to 29 March

- **Measured: school jobs ran on both public holidays.** Good Friday listed 5 lunch and lunchbox jobs ([the iPad that morning](evidence/good-friday-ipad.png)) and Easter Monday 2, all counted against the children. Measured cost: Jack $0.60, Chloe $0.43, Liam $0.31, Ruby $0.25, and Ollie $0.10 later for a reading job in the holidays. The app has no "no school today", and pausing each school job for one day is a form per job.
- **Measured: deposits start in US dollars.** Each of the three $10 Easter deposits opened with USD selected. The driver changed each to AUD.
- **The driver's error.** On Easter Sunday the driver tried to tick "Easter lunch dishes, all hands" for five children on the laptop at 2:30 p.m. The deposits had just run on the same laptop and left it on the money page, so all five ticks failed and the job was never recorded. The driver believed the ticks had gone through, so Bec's review did not catch it. It cost Chloe $2.61, Liam $1.50, Jack $0.85 and Ruby $0.84 in the second fortnight. The app was not at fault. **Inferred:** the job stayed unticked on that day's list, where a parent stepping back through the day would have found it.

### The clocks · 4 April

**Measured:** at 2:30 a.m. daylight time, 2:30 a.m. standard time and 3:15 a.m. standard time, the laptop's list read Saturday 3 April, Saturday 3 April and Sunday 4 April. The family day turned over at 3 a.m. standard time, once ([screenshot](evidence/dst-end-ipad.png)).

### Holidays · 9 to 16 April

- **Pauses.** Bec paused three school jobs from 12 to 26 April in 21 form actions. Each pause skipped the right days in Sydney: Jack's lunch from Monday 12 April, Mia's Thursday lunch on 15 and 22 April. The day-early pause seen in Ohio affects only time zones west of UTC.
- **Measured:** saving a pause closes the chore form, as in the first walkthrough.
- **Josh's camping weekend.** The time off saved; his pool test and bathroom were uncovered ([screenshot](evidence/timeoff-josh-camping.png)).
- **The holiday Monday** ([screenshot](evidence/holiday-monday-ipad.png)): Mia's and Ollie's holiday jobs and no school jobs.
- **Measured:** Bec's three pauses missed Ollie's Wednesday reading, which showed on 14 April. This was the plan's mistake, not the app's.

## Money

| Child | Fortnight | 5–18 Mar | 19 Mar–1 Apr | 2–15 Apr | Total |
|---|---|---|---|---|---:|
| Josh | extras only | $23 | $23 | — | $46.00 |
| Chloe | $20 | $12.00 (15/25) | $9.57 (11/23) | $16.43 (23/28) | $38.00 |
| Jack | $30 | $19.38 (62/96) | $15.28 (54/106) | $19.12 + $13 (65/102) | $66.78 |
| Liam | $24 | $13.87 + $8 (26/45), +$1.06 on 2 Apr | $14.50 + $8 (29/48) | $9.60 + $8 (8/20) | $63.03 |
| Mia | $10 | $7.78 (7/9) | $7.14 + $5 (5/7) | $5.83 (14/24) | $25.75 |
| Ruby | $16 | $15.36 (48/50) | $13.75 (49/57) | $14.19 + $5 (55/62) | $48.30 |
| Ollie | $6 | $3.27 + $5 (6/11) | $2.25 (3/8) | $2.18 (8/22) | $12.70 |

Chore pay with done/assigned weight in brackets, plus fixed rewards. Every figure equals the sum from the day lists ([CSV](evidence/hayes-tran-fortnight-check.csv)). Liam's third fortnight is 20 weight, not 45, because his time off took his jobs out of the sum.

| Ledger, measured | |
|---|---:|
| Three paydays (19 Mar, 2 Apr, 16 Apr), including $98 of fixed rewards and the $1.06 correction | $300.56 |
| Deposits: Easter money | $30.00 |
| Withdrawals: Jack's boots $13, Chloe's present $22, Mia's movies $10 | $45.00 |
| Splits between Spend and Save, 18 transfers | $76.00 moved |
| Children to Chloe for the present, 4 transfers | $12.00 |
| Balances at the end, 13 envelopes | $285.56 |

- **Payday.** The fortnightly queue worked: "Ready to deposit · 7 · $107.66" with a row per child, Select all, a confirmation listing each amount, and an outcome per child ([payday 1](evidence/payday-1.png), [2](evidence/payday-2.png), [3](evidence/payday-3.png)). Josh, with extras only, was paid his $23 alongside the others.
- **Goals need money first.** When the envelopes were made on 7 March, the Goal currency list read "No monetary currencies available" ([screenshot](evidence/goal-currency-none.png)), because no envelope held AUD yet. Goals went on after the first payday, and all four saved in AUD.
- **Jack's boots.** He asked for $25 from a Spend of $13.63. "Confirm Withdraw" stayed grey with no message ([screenshot](evidence/withdraw-too-much.png)). The whole $13.63 was refused as well: the stored balance was 13.629999999999999. He withdrew $13. Mia's Spend, $10.92 on 13 April, was stored as 10.920000000000002; she had less than the $12 she wanted and took $10.
- **Measured: gifts between children failed the first time.** On 3 April Liam, Mia, Ruby and Ollie each tried to send Chloe $3. The Amount box was disabled until a currency was chosen, and nothing on the form said so ([screenshot](evidence/give-failed-Liam.png)): the family has one currency, and the box reads "Select currency...". On 8 April, with the currency chosen first, all four went through.
- **Splits are manual.** Each split is two transfers. Bec did Ruby's and Ollie's; the older children did their own.
- **Inferred:**
  - A one-currency family should never see a currency picker.
  - Balances should be stored in cents.
  - A disabled button should say why: "Spend has $13.63".

## Problems, most serious first

| # | What | Measured | Affects |
|---|---|---|---|
| 1 | Custody fortnights cannot be entered as one job: weeks start on Monday, with no setting to change it | 18 jobs wrong on the first days; fixing them took 16 more jobs and 373 form actions | Every shared-care family |
| 2 | Time off cannot hand a job to someone who was not on it | 33 "Uncovered" notices on 13 days, none dismissable; cover jobs had to be made separately | Sick days, injuries, shifts |
| 3 | A correct tick by a sibling blocks time off for the whole range | Liam's six weeks refused; saved a week later from a later date | Injuries, any cover done before the paperwork |
| 4 | Routines ignore who is in the house | 628 of 1,152 children's routine steps were for an absent child; up to 32 a day | Shared care, trips |
| 5 | Money screens assume US dollars | Deposit opens in USD; reward picker has no AUD ("No unit found."); goals impossible until money exists | Every family outside the US |
| 6 | Balances stored as floating point, and disabled money buttons give no reason | $13.63 shown, 13.629999999999999 stored, withdrawal refused; transfer amount disabled until a currency is picked | Children using money themselves |
| 7 | No "no school today" | School jobs on Good Friday and Easter Monday counted against 5 children | Public holidays, pupil-free days |
| 8 | The time-off list names jobs by title only, and lists every job the person has ever had | Jack's list showed "Load the dishwasher after dinner" 5 times, plus the Easter dishes and pool filter weeks after they were done; Liam's showed 8 routine steps | Parent time on bad days |
| 9 | An every-2-weeks job reopens with its days hidden | Custom, interval, unit and days again for each edit | Changing a custody job |
| 10 | "Starts later" hides jobs a parent has just made | 5 searches needed a second filter | Edits on the day |
| 11 | The first-due warning fires for weekend jobs that are right | 11 warnings, 2 useful | Trust in the warning |
| 12 | Routine steps default to the first person | Bec on all 8 steps | Setup |

Problems 5 and 6 are plain defects. Problems 1 to 4 are design questions that any shared-care family runs into in its first week.

## Interface considerations for a family like this

All inferred from what the run measured.

- **The household needs a calendar of who is home before it needs a list of jobs.** Most problems here come from the app not knowing that Ruby is at her dad's this week. A per-person "here / away" pattern, with a changeover time, would let jobs, routines, time off and the payday all follow it. Weeks starting on a chosen day would be a smaller step.
- **The kitchen iPad shows a different family each week.** On an other-week Monday the iPad's sidebar still lists all ten people, and the routines count four children who are away. A view that shows only who is home today would suit the shared screen.
- **Time off should be about cover, not absence.** Here the common case is "Jack does Liam's dishwasher until his cast is off". A "who covers?" choice in the dialog would solve problems 2 and 3, and would credit the right child.
- **Changeover day is the busiest day of the fortnight and the most confusing on the list.** Friday morning's jobs belong to the children leaving and Friday evening's to the children arriving. A small "arriving tonight" and "leaving today" marker in the day list would help.
- **Fortnightly pay fits.** Paying on changeover Friday, before the children leave, worked. Each fortnight's pay was easy to check against the 14 days.
- **Children's money needs plain refusals.** Four children failed the same transfer in the same way, and two could not withdraw the whole of their own money. Neither form said why.

## Not covered

- Only the screens on the PowerSync build, in Chromium. The old InstantDB screens were not run.
- Offline, the countdown runner, calendar, task series, messages and notifications.
- Real human timing.
- **Gaps in the simulation itself:**
  - Liam ticked three jobs the day after breaking his wrist, because the driver went on after his time off was refused.
  - He also claimed the car wash on 4 April with his arm in plaster.
  - The five Easter ticks failed on the driver's side.
  - Each is described where it happened. The app's records and every payout check are complete.

## Records

Kept outside the repository, under `.migration/big-families/`, with the driver: the six weeks' event log, the simulated truth, the day lists read at each payday, and the analysis. The [evidence](evidence/) folder holds the screenshots and three CSVs. Everything here is invented and contains no family data.
