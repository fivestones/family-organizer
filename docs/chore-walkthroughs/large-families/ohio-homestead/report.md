# The Kesslers · 35 days on PowerSync

> Kept as a record of the run. The wording is partly British or Australian; new writing in this project uses American English.

[Scenario and sources](scenario.md) · [Weekly pay, checked](evidence/kessler-weekly-check.csv) · [Ledger](evidence/kessler-ledger.csv) · [Closing balances](evidence/kessler-balances.csv)

**The arithmetic held; the household rules around it did not always.** All 36 settlements matched weight sums worked out apart from the app: 35 child-weeks and one for Abigail's babysitting. Every day's assignments matched an independent schedule, 1 March to 5 April. The app carried a real large-family load: 22 to 60 jobs a day plus 40 routine steps, 1,855 ticks, 330 sign-in changes on the kitchen iPad. Three things would trouble this family in real life:

1. Three sick days took Jonah's and Hazel's monthly zones from them for the rest of March. Ezra and Naomi did their zones instead, for the same pay.
2. A week's pause, set in New York, moved every skipped practice day back by one, so piano appeared on both ends of spring break.
3. On sick days, up to 17 yellow "Uncovered" notices stacked above the day's list. None offered a way to give the job to someone for the day.

## How it was run

- **A fresh install.** The PowerSync build ran on the local test stack: Postgres and the sync service in Docker, the app on port 3210, starting from zero members, chores and transactions.
- **Six devices, each a separate browser with its own local database, syncing through the service.** Miriam's laptop (1440×1000), four phones (390×844: Miriam, Nathan, Abigail, Ezra) and the kitchen iPad (820×1180). Every device's clock was set to the family's time in America/New_York, and the server's clock for money writes with them.
- **Everything through the screens.** Every member, job, tick, time off, envelope, deposit and payment was entered by clicking and typing, as a parent or child would. The database was only read, to check.
- **Behaviour from fixed rates.** Whether a child did a job, and whether they ticked it, came from seeded per-child rates in the [scenario](scenario.md#the-month-as-planned). The month can be replayed exactly.
- **Two independent checks.**
  - A schedule written from the scenario and from the time-off dialog's own wording predicted each day's list. It is not the app's code, which was not read until after a disagreement.
  - Weight sums from the saved ticks predicted each payout.
- **Measured and inferred are kept apart.** Counts, amounts and what screens showed are measured. Anything about how long a person would take, or how they would feel, is marked as inference. The driver's own times are not human times.

## Setup night · 28 February

Miriam created the household, the ten other people, the time zone, the family payday, seven allowance terms, 65 jobs and two routines. The time zone saved first time with the stock windows: the fix from the previous round held.

| Step | Measured |
|---|---|
| Members, zone, payday, terms | 76 actions |
| 65 jobs through the chore form | 872 form actions, 13.4 a job |
| Two routines | Both saved with Miriam on every step |
| Removing Miriam from the 8 routine steps | 8 separate chore edits, about 32 clicks |
| Saved jobs compared with the scenario | 73 rows, 0 differences |

- **Routine steps default to the first person in the family.** The routine editor's "Who" chips start with the first family member selected (here Miriam), and they apply only to steps added after the change. The old editor does the same. Miriam had to edit each step as a chore to take herself off.
- **An anytime job reads "Anytime • 3:00 AM-3:00 AM"** on the All chores page.
- **Inferred:** at a careful 3 seconds an action, setup is about 50 minutes of form filling. A family this size would want to copy a job ("same, but for Hazel on Fridays") and to make a chore for several people at once with different days. Seven of the 65 jobs are "Do my laundry" or "Cook dinner" repeated for a different child and day.

## A day in the house

On Monday 1 March the family's list held 46 jobs and 40 routine steps. Tuesdays (co-op) ran 31 to 34 jobs; Saturdays 45 to 60. Naomi had 9 jobs and 4 routine steps on a Monday; Micah, at 7, had 8 and 8.

| Measured over the run | |
|---|---:|
| Ticks made | 1,855 |
| Made on the kitchen iPad | 1,504 (81%) |
| Made for someone else (a sibling or parent ticking) | 846 (46%) |
| Sign-in changes on the iPad | 330, about 9 a day |
| Jobs done and ticked by the family on the day | 973 of 1,051 done |
| Ticked by Miriam in her Sunday reviews | 23 |
| Done but never recorded | 54 |
| Routine steps done / ticked | 812 / 583 |

The 54 unrecorded jobs cost the children $6.02 in all. Ezra lost $2.89 of it, mostly evening jobs ticked on no device.

**What the screens did well (measured):**
- The day list sorted every job into Late, Now and Upcoming by its window, and every device showed the same list within the sync interval.
- Routine rows folded 40 steps into two rows with progress ("Morning routine 14/24"). That is the only reason the list stayed usable on the iPad.
- Micah ticked Pearl's barn cats by mistake. The status bar read "Recorded for Pearl · Feed the barn cats", and [Undo](evidence/wrong-tick.png) removed the record.

## The month

| Week | Events | What the app did (measured) |
|---|---|---|
| 1–7 Mar | Offline barn; wrong tick and Undo; first egg money; envelopes; first review | Review: 5 animal jobs ticked late, 10 marked not done, 36 actions |
| 8–14 Mar | Stomach bug, five children; kidding watch; clocks change | Time off for 4 children, one a day late; up to 17 Uncovered notices; dusk window edited |
| 15–21 Mar | Payday two days late; bottle-feeding; date night; Ezra away; Jonah's birthday | Late payday paid both weeks correctly; claim guard held; milking uncovered on Saturday |
| 22–28 Mar | Baseball; late tick on a paid week; storm; guest room; Easter | Exact $0.12 correction offered; storm claim locked to Jonah |
| 29 Mar–5 Apr | Spring break; piano paused; Hazel away; April zones | Piano shown on 29 Mar and 3 Apr; final payday $38.32 |

### Sickness · 9 to 14 March

Miriam entered time off for Micah and Pearl (10th), Hazel (11th) and Jonah (entered on the 12th for the 11th). She opened Settings, chose the child, pressed Time off, set the dates and ticked each job. [Hazel's dialog](evidence/timeoff-hazel.png) is typical.

- **Measured:**
  - 7 time-off entries over the month needed 146 actions. Ticks per entry ranged from 6 (Pearl) to 21 (Jonah). There is no "all of this person's jobs".
  - The chore list sits in a box about five rows high, and routine steps are listed with the jobs.
  - The preview showed each changed day, for example "Thu, Mar 11 · Unload the dishwasher · Hazel → Uncovered · nobody owes this".
  - Entering Jonah's time off a day late rewrote the 11th correctly. Nothing had been ticked for him, so nothing blocked it.
- **Uncovered jobs piled up.** On the 11th, [17 notices](evidence/sick-uncovered.png) stood above the list, each "Uncovered · Feed the dog (morning) · Everyone is away. No weight assigned." None has an action. To have Naomi feed the dog for three days, Miriam would have to edit the chore's people, then edit it back.
- **Turns passed as the dialog says**, and the daily rotations kept the shift afterwards. Micah took Hazel's breakfast table turns, so from the 14th the daily alternation ran one day later than before the bug. That matched the dialog's wording and the independent schedule.

### Zones after the sickness · measured, and the main finding

The four zones and the four Saturday deep cleans rotate monthly. Under the dialog's rule ("the rotation continues from whoever takes the turn, including the rest of a week or month"), a sibling who covers a zone for one sick day keeps it until the month ends.

| Zone weight, 15–31 March | Plan | Actual |
|---|---:|---:|
| Ezra | 28 | 60 |
| Naomi | 28 | 52 |
| Jonah | 28 | 0 |
| Hazel | 28 | 0 |

Ezra's away Saturday on the 20th then moved the Saturday deep cleans from Ezra to Naomi. In April the cursor carried on from the new holders: Jonah held 20 zone weight in the first four days, Naomi 12, and Hazel and Ezra none. The plan was 8 each.

- **Effect on money (measured):** Jonah and Hazel lost zone weight from both sides of their percentage, so their pay barely moved. Ezra and Naomi carried twice the zone work for the same weekly amount.
- **The warning:** the preview shows the later days, for example ["Mon, Apr 12 · Tidy the living room · Jonah → Hazel"](evidence/timeoff-zone-preview.png) after Jonah's return on the 9th. It is a list of rows, and nothing says "Hazel keeps this zone until 30 April".
- **Inferred:** a parent of eight who has just ticked 21 boxes for a sick child will not read that list.

### The clocks · 14 March

The hens go in at dusk; the job was set to 6:45–7:30 PM. After the clocks went forward, at 8:15 PM the row still said [6:45–7:30 PM](evidence/hens-after-dst.png), with a pill reading "in 10m 0s". Miriam edited it to 7:45–8:30 PM. The app has no sunset-relative time.

**Inferred:** a homestead edits every dusk and dawn job twice a year, plus a gradual drift each month.

### Claims · 19 and 24 March

- **Babysitting.** Abigail claimed it on her phone. On the iPad, once synced, Naomi's slot read "claimed by Abigail" and was [disabled](evidence/claimed-babysit.png). The same row showed "+10m 0s over" in an orange warning pill beside the won job.
- **Storm branches.** Jonah claimed them. Ezra's slot read "claimed by Jonah" with the tooltip "Completed by Jonah" and could not be pressed ([evidence](evidence/storm-claimed.png)). Ezra helped, so Miriam paid him $4 by hand.
- **Measured:** 11 paid extras, $50 in all, each paid once to the claimant.

### A job ticked after its week was paid · 23 March

Hazel cleared the dinner table on the 18th and nobody ticked it. The week was paid on the 22nd. Miriam ticked it on the 23rd. The next payday showed a [Correction](evidence/correction.png) row:

| | |
|---|---:|
| Paid when settled | $3.26 |
| Now owed | 30 of 40 weight · $3.38 |
| Difference | $0.12 |

The row named the job and day ("done after it was settled, +1 weight"), and Miriam deposited it with one button. This is the best screen in the run.

### Spring break · 29 March to 4 April

Miriam paused piano from Monday 29 March, resuming Monday 5 April. [The dialog](evidence/pause-piano.png) saved at once and closed the edit form. The saved pause was:

```
skipped: 2027-03-28, 03-30, 03-31, 04-01, 04-02
```

Piano is Monday and Wednesday to Saturday, so the skipped dates should be 29 and 31 March and 1, 2 and 3 April. Each date is one day early. Naomi's piano appeared on Monday 29 March, and both girls' on Saturday 3 April.

**Cause (read in the code after the run):** `formatDateOnly` in `lib/chore-schedule.ts` turns a UTC-midnight date into text with date-fns `format`, which uses the device's local time. West of UTC that gives the day before. The old and new screens share the file. In Kathmandu or London the same pause would be right.

## Money

| Child | Weekly | 1–7 Mar | 8–14 | 15–21 | 22–28 | 29 Mar–4 Apr | Total |
|---|---|---|---|---|---|---|---:|
| Abigail | extras only | — | — | $12 | — | — | $12.00 |
| Ezra | $7.50 | $6.42 (77/90) | $5.21 + $3 (59/85) | $6.47 (63/73) | $5.76 (66/86) | $6.37 + $3 (73/86) | $36.23 |
| Naomi | $6.50 | $5.70 + $5 (57/65) | $4.82 (66/89) | $5.88 (86/95) | $5.65 + $4 (80/92) | $6.21 + $5 (86/90) | $42.26 |
| Jonah | $5.50, $6 from 22 Mar | $4.52 + $3 (69/84) | $4.28 (35/45) | $5.12 (67/72) | $4.57 + $7 (70/92) | $5.10 (79/93) | $33.59 |
| Hazel | $4.50 | $4.50 (55/55) | $3.21 (20/28) | $3.38 (30/40) | $3.38 + $5 (36/48) | $4.50 + $3 (18/18) | $26.97 |
| Micah | $3.50 | $2.83 (55/68) | $2.16 (21/34) | $2.57 (50/68) | $1.96 (37/66) | $2.86 (58/71) | $12.38 |
| Pearl | $2.50 | $1.91 (29/38) | $1.58 (12/19) | $1.91 (29/38) | $1.45 (22/38) | $1.64 (25/38) | $8.49 |
| Levi | $1.50 | $1.07 (5/7) | $0.64 (3/7) | $0.86 (4/7) | $0.64 (3/7) | $0.64 (3/7) | $3.85 |

Chore pay with done/assigned weight in brackets, plus fixed rewards. Every figure equals the independent sum ([CSV](evidence/kessler-weekly-check.csv)).

| Ledger, measured | |
|---|---:|
| Five paydays (8, 17, 22, 29 Mar, 5 Apr) | $175.77 |
| of which fixed rewards | $50.00 |
| Deposits by hand: egg money $160, birthday $20, milking cover $6, storm help $4 | $190.00 |
| Withdrawals: cleats $28, Easter offering $6.50 | $34.50 |
| Envelope splits, 26 transfers | $45.50 moved |

- **Payday screen.** [The screen](evidence/payday-1.png) listed everyone due, with Select all, Review payments, a confirmation naming each amount and the total, and an outcome per child. A late payday (17 March) paid the right week.
- **Measured:** the payday page shows a "Simulated Date" picker to the parent. It is a debugging control in the page's header, in both the old and new screens.
- **Splits are manual.** Each split is two transfers of about four actions. The older children did their own on their phones or the iPad: Naomi 10 transfers, Ezra 6, Jonah 2, Hazel 2. Miriam did 6 for the little ones in week 1.
- **Inferred:** by week 3, a real family would want a split rule ("10% to Give, 30% to Save on every payday") rather than 26 transfers a month.
- **A withdrawal asks for the currency** even in a family with only dollars. One extra pick on each of 7 withdrawals.
- **Time off pays the full allowance for what remains.** Hazel was away four days of her last week, did all 18 weight left to her, and got her full $4.50. Naomi did 86 weight for $6.21. This is consistent with the rules, but some families would want time off to reduce the amount instead.
- **Egg money went into Naomi's default envelope**, Spend, where it mixes with her allowance ($179.51 at the end). A family with a child's business would keep a separate envelope. The deposit dialog allows choosing one; the default made it easy to forget.

## Offline · 3 March and 5 April

- **On 3 March nothing happened to test.** Ezra's phone was offline in the barn, but the simulation had him forget to tick the milking that morning, so there was nothing to save. [The phone](evidence/offline-barn.png) showed the job as Late and pending, with a pill reading "in 11h 30m".
- **The repeat on 5 April (measured):** with the phone offline, a tick showed at once, and the record reached the server within seconds of reconnecting.
- **The repeat [left the job done on the phone](evidence/offline-tick.png)** before the record was sent.
- **The offline badge was hidden.** It existed with the text "Offline" but was not visible at phone width: compare the [phone's header](evidence/offline-barn.png) with the laptop's "Synced" pill. Ezra had no way to know he was offline.
- **At phone width the routine row loses its step names.** It shows the numbers 1 to 4 and the children's chips, with Levi's chip cut off at the right edge ([same screenshot](evidence/offline-tick.png)). A child cannot tell "Pajamas on" from "Brush teeth" without turning the phone.

## Problems, most serious first

| # | What | Measured | Affects |
|---|---|---|---|
| 1 | Time off in a monthly rotation hands the job over for the rest of the month, and shifts next month | Zone weight 60/52/0/0 against 28 each | Fairness, pay |
| 2 | A bounded pause skips the wrong days west of UTC | Exdates one day early; piano shown on both ends | Schedules, pay for weighted jobs |
| 3 | Uncovered jobs have no "give to someone for these days" | Up to 17 notices on one day, none actionable | Sick days, trips |
| 4 | Entering time off is a tick per job | 146 actions for 7 entries; no select all | Parent time on bad days |
| 5 | The payday page shows a "Simulated Date" control | Visible to parents | Trust in the money screen |
| 6 | Countdown pills contradict the window | "in 10m" 45 minutes after a window closed; "in 11h 30m" for a morning job; "+10m 0s over" on a won job | Confusion |
| 7 | Done jobs sit under a "Late" heading | Screenshots | Tone for children |
| 8 | The offline badge is hidden on phones, and routine rows lose their step names | 390 px phone | Lost ticks, children's own use |
| 9 | Routine steps default to the first person | 8 edits to fix | Setup |
| 10 | Withdrawals ask for the currency in a one-currency family | 7 extra picks | Friction |
| 11 | Fixed-time windows for dusk and dawn | One edit after the clocks changed | Homesteads |

Problems 2 and 5 are plain defects. Problems 1 and 3 are design questions that grow with family size.

## Interface considerations for a family this size

All inferred from what the run measured.

- **The iPad is the family's real device.** 81% of ticks and 9 sign-in changes a day went through it. Signing in as yourself is right for older children, but nearly half of all ticks were for someone else.
  - "Viewing Family" with one tap per job works.
  - A "who did this?" prompt is missing: it would credit Micah for sweeping on Jonah's baseball nights. The app recorded Jonah, because the job was his.
- **The list needs a "mine and my buddy's" view.** A Saturday list of 60 jobs is long even split into Late/Now/Upcoming. The member sidebar filters to one person; families who pair children need two.
- **Balances are on the shared screen.** The iPad's member list shows each child's total ("Naomi $107.40") to everyone who passes. Some families would hide it.
- **The Sunday review is one day at a time.**
  - Miriam's weekly review meant stepping back through seven days on the day list and ticking or right-clicking. Each review needed 30 to 40 actions.
  - A week grid (children down, days across, unticked jobs as cells) would be one screen.
  - Right-click for "not done" is invisible on a touch screen without the 600 ms press.
- **Routine steps for absent children stay pending.** Sick children's bedtime routine steps still showed as open. Their time off could include them (the dialog lists them), but at the cost of more ticks.
- **Zones want their own idea.** "Owner for the month, covered on sick days" is not a rotation with time off. The independent schedule agreed with the app every day, so this is the rule as written, not a slip. The rule fits daily jobs and is wrong for owned areas.

## Not covered

- Only the screens on the PowerSync build, in Chromium. The old InstantDB screens were not run.
- The countdown runner, calendar, task series, messages and notifications.
- Real human timing. Driver times are not shown because they are not meaningful.
- Three short gaps in the simulation's own record, from days resumed after a driver error: part of 20 March, and the hours before resuming on 19, 23 and 24 March. Those rows are missing from the "done but never recorded" count. The app's records and every payout check are complete.

## Records

Kept outside the repository, under `.migration/big-families/`, with the driver: the month's event log, the simulated truth, and a full database read at the end. The [evidence](evidence/) folder holds the screenshots and three CSVs. Everything here is invented and contains no family data.
