# Large families · three month-long walkthroughs

Three invented households, each researched from writing by and about families of that kind. Each was modeled in Family Organizer and run for at least a month on a fresh PowerSync install, with chores and allowance at the center. Every entry went through the app's screens on simulated phones, tablets and laptops. Each run was checked against a schedule and pay sums worked out apart from the app.

| Family | Size | Situation | Scenario | Report |
|---|---|---|---|---|
| The Kesslers, Ohio | 2 parents, 9 children aged 1 to 17 | Homeschool homestead: goats, hens, a wood stove, a co-op day, a teen at college and work | [Scenario](ohio-homestead/scenario.md) | [35 days, March 2027](ohio-homestead/report.md) |
| The Hayes–Tran family, New South Wales | 2 parents, 8 children aged 3 to 19 | Blended family: alternating-week custody with a Friday changeover, a step-parent's younger two on alternate weekends and Wednesday nights, Easter on a changeover weekend, the clocks going back, a school break | [Scenario](nsw-blended/scenario.md) | [Six weeks, March to April 2027](nsw-blended/report.md) |
| The Brennans, Lancashire | 2 parents, 12 children from newborn to 19 | Homeschooling family: three meals and three loads of laundry a day at home, forest school, co-op and swimming during the school term, a baby born mid-run, Easter and the clocks on the same Sunday, chickenpox, a scout camp, euros from Granny, monthly pay | [Scenario](lancashire-home-ed/scenario.md) | [Two months, March to April 2027](lancashire-home-ed/report.md) |

## The three side by side

| Measured | Kesslers | Hayes–Tran | Brennans |
|---|---|---|---|
| Days run | 35 | 42 | 61 |
| Devices | 6: laptop, iPad, 4 phones | 7: laptop, iPad, 5 phones | 8: PC, tablet, 6 phones |
| Jobs on setup night, form actions a job | 65, 13.4 | 53, 14.7 | 64, 13.0 |
| Jobs on the family list a day | 22 to 60 | 5 to 29 | 37 to 66 |
| Routine steps a day | up to 40 | up to 40 | up to 44 |
| Checkoffs | 1,855 | 971 | 3,581 |
| Logins on the shared kitchen device | 330, 9 a day | 80, 2 a day | 1,147, 19 a day |
| Pay | Weekly, 5 paydays, $175.77 | Every two weeks, 3 paydays, $300.56 | Monthly, 2 paydays, £243.15 |
| Pay matching the day lists | 36 of 36 | 18 of 18 | 13 of 16, the other 3 changed by a rotation edit |
| Correction for a checkoff after payday | $0.12, exact | $1.06, exact | £0.03, exact |
| Done but never recorded | 54 jobs, $6.02 | 86 jobs, $44.62 | 373 jobs, about £30 |

**What held in all three (measured).** The schedule engine and the pay arithmetic. Daily, weekly, every-two-weeks and monthly rotations, time off, pauses, the clocks changing in both directions, and the family day turning over at 3 a.m. all produced the lists an independent plan predicted. Every payout matched the day lists it was drawn from, except where a parent changed a rotation afterwards. A checkoff after payday produced an exact correction three times out of three, with the job and day named. In the Brennans' run, the one that counted it, every one of 3,581 checkoffs from eight devices reached the database.

**What went wrong in more than one family (measured).** A dash means the run did not meet it, either because the situation did not arise or because it was not looked for.

| Problem | Kesslers | Hayes–Tran | Brennans |
|---|---|---|---|
| Time off cannot hand a job to a sibling: it becomes "Uncovered", seen only by a signed-in parent | Up to 17 notices on a sick day | 33 notices on 13 days | The cat on no list for 7 days |
| A sibling's correct checkoff blocks time off for the whole range | — | Liam's six weeks | Thomas's camp, entered afterwards |
| Routines ignore who is home or ill | — | 628 of 1,152 steps for an absent child | 88 steps for two sick children |
| No way to say "not today" for a group of jobs | — | Good Friday and Easter Monday | Forest school on the morning of the birth |
| Time off shifts a rotation beyond the days off | Monthly zones for the rest of March | — | Pans one place on for 30 days |
| The time-off dialog lists every job the person ever had, routine steps and old one-offs included | A checkbox per job, 146 actions for 7 entries | Duplicates and weeks-old one-offs | The same, with 8 routine steps |
| The routine editor starts with a parent on every step | Miriam, 8 edits to fix | Bec on all 8 | Clare; the "who" group shows only after the first step |
| Money screens assume US dollars | A currency pick on every withdrawal | No AUD in the reward picker | Every deposit opened in USD; euros forced a pick on every transfer |
| "Simulated Date" control on the payday page | Yes | — | Yes, on a phone too |
| Phone layout at 390 px | Offline badge hidden; routine steps lose their names | — | Day carousel behind an unlabeled button; rows cut off |

Found once, and not seen where the conditions differed:

- **Kesslers:** a bounded pause skips the wrong days west of UTC. Pauses in London and Sydney were right.
- **Hayes–Tran:** no week-start setting for two-week custody blocks. Balances stored as floating point, which blocked a withdrawal. The Brennans' 29 balances were all whole pence.
- **Brennans:**
  - Changing a rotation's people rewrites every past day and reopens a paid month.
  - A raise part-way through a month applies to the whole month.
  - "Combined" balances list two currencies without combining them.

**What the three have in common (inferred).** The app works out the past from today's settings. That is why the arithmetic is reliable when nothing changes, and why it struggles with what large families do constantly: cover for someone, cancel a day, correct last week, take a child off a rotation. The fixes that would help all three are:

1. **Corrections take effect from a date.** A rotation change, a new person on a job, or time off entered late should leave days before that date as they were seen and paid.
2. **Cover is a choice.** Time off should ask who takes each job, from the whole family, and put it on that person's list.
3. **A two-tap "not today"** for one person's day or a set of jobs.
4. **Routines that skip a person who is away or ill.**
5. **Saying who you are on a shared device costs one tap**, and babies stay out of the picker.
6. **The family's own currency everywhere.** The payday page is a parent's screen, and loses its debugging control.

**Pay frequency (inferred).** Weekly pay suited the youngest children and cost the most parent time: five paydays and 26 transfers in a month. Monthly pay was the lightest, at one screen of 8 or 9 rows. Its corrections arrive a month late, though, so a mistake like the Brennans' rotation edit sits unnoticed for weeks.

**The fixes** are planned in the [implementation plan](implementation-plan.md), roadmap queue 7.7D, with David's decisions of December 21 and 22, 2026.

**Wording.** The six scenarios and reports keep the British and Australian words those families typed, and some of that wording in the text around them. Don't copy it. The app, its code and every other document use American English: "check off", "rotation", "every two weeks".

The driver that ran them lives outside the repository under `.migration/big-families/`, with each run's log and final database read.
