# The Brennan family · two months on PowerSync

> Kept as a record of the run. The wording is partly British or Australian; new writing in this project uses American English.

[Scenario and sources](scenario.md) · [Monthly pay, checked](evidence/brennan-month-check.csv) · [Ledger](evidence/brennan-ledger.csv) · [Closing balances](evidence/brennan-balances.csv)

**The schedule held up under everything the two months threw at it. Changing it after the fact did not.** The family put 37 to 66 jobs a day on the list, plus 20 to 44 routine steps. On 60 of 61 mornings, the app gave every job to the person the family's own plan said it should. That covered:

- daily and weekly rotas, and fortnightly bins from a chosen Monday;
- three children's time off;
- pauses entered on a phone;
- a baby added to the family halfway through;
- the clocks going forward on Easter morning.

Both paydays matched the day lists for the 13 child-months the rota edit did not touch. The late-tick correction was exact to the penny. Five things would trouble this family in real life:

1. **Changing who is on a rota rewrites history.** Clare took Patrick off the pans rota on 18 April. Every past day from 1 March was reassigned to Anna or Grace. Jobs Patrick and Grace had done now show as someone else's and pending. April's pay shifted between the three by up to 89p. March was already paid, and it reopened with two corrections labelled "Review time off": 87p to Anna, and a 24p withdrawal from Grace.
2. **Exceptions after the fact cannot be entered.** The baby came at 4 a.m. on a forest-school Monday. The app has no "not today", so 12 forest-school jobs stayed on six children's lists. Thomas's scout camp was entered on the Sunday he came back, and was refused three times with "Review the existing checkoff before changing this turn".
3. **The kitchen tablet is a sign-in queue.** Six children ticked there: 2,379 ticks and 1,147 sign-ins in 61 days, 19 a day. The picker lists all 14 people, babies included.
4. **On a phone the past is hidden.** At 390 pixels the day carousel sits behind an unlabelled calendar button. Tom needed it 11 times to review a week. Job titles and badges run off the right edge.
5. **Pounds, not dollars, and euros too.** All 16 deposits opened in US dollars. Once Granny's euros were in the Spend envelopes, every Spend-to-Save move asked for a currency, 8 of 8 at the May payday.

## How it was run

- **A fresh install.** The PowerSync build ran on the local test stack: Postgres and the sync service in Docker, the app on port 3210, starting from zero.
- **Eight devices, each a separate browser with its own local database, syncing through the service:**
  - The schoolroom PC (1280×800), used by Clare and sometimes Thomas.
  - The kitchen tablet (800×1280), used by Thomas, Lucy, Francis, Bridget and Peter.
  - Six phones (390×844): Clare, Tom, Dominic, Anna, Patrick and Grace.

  Every clock ran in Europe/London with an en-GB locale, through the start of British Summer Time.
- **Everything through the screens.** Every member, job, tick, pause, time off, envelope, deposit and payment was entered by clicking and typing. The database was only read, to check.
- **Behaviour from fixed rates.** Whether each child did a job, and whether they ticked it, came from the seeded rates in the [scenario](scenario.md#the-two-months-as-planned). Nobody did a job while out, ill or away.
- **Three independent checks:**
  - **A presence model** predicted every morning's list. It was written from the week's timetable, the term dates and the family's intentions, apart from the app. Its rotation rule is the one the time-off dialog states: "the rotation continues from whoever takes the turn".
  - **The morning lists.** Each morning the driver recorded the lists the family saw.
  - **The payday lists.** At each payday it read the month's day lists again. It summed each child's assigned and done weight, and compared the sums with what the app paid.
- **Measured and inferred are kept apart.** Counts, amounts and what screens showed are measured. Anything about how long a person would take, or what they would expect, is marked as inferred. So is anything read from the code rather than seen on a screen.

## Setup night · 28 February

Clare created the household on the schoolroom PC:

- 12 other people;
- the time zone and a monthly payday;
- eight allowance terms;
- 64 jobs and two routines.

| Step | Measured |
|---|---|
| Members, zone, payday, terms | 84 actions |
| Time zone | Saved first time |
| Family payday ([screenshot](evidence/setup-payday.png)) | "Every month on the 1st, paid the next day", from 1 March, with a table of periods: March is ready to pay on Thu 1 Apr |
| 64 jobs through the chore form | 834 form actions, 13.0 a job |
| Choosing GBP as a paid extra's currency | 2 of 2 needed the Escape workaround |
| Two routines ([screenshot](evidence/routine-editor.png)) | 45 form actions |

- **The monthly payday reads two ways.** "Every month on the 1st, paid the next day" sounds like payment on the 2nd. The table underneath says 1 April for March, which is right: the 1st starts each period, and March is paid the day after it ends.
- **The routine editor hides "who" until there is a step.** Clare meant to pick the six children first. The "Who the new steps are for" group only appears after a step has been added. It starts with Clare herself chosen, so she had to take herself off. All 8 steps saved with the right children.
- **Inferred:** at 3 seconds an action, setup is about 48 minutes of form filling.

## A day in the house

| Measured over 61 days | |
|---|---|
| Jobs on the family list each day | 37 to 66, average 52.9 |
| Routine steps each day | 20 (weekends) to 44 (weekdays) |
| Jobs a day, by child (average, busiest day) | Francis 10.0 (15), Bridget 8.4 (12), Grace 7.8 (13), Lucy 7.8 (10), Thomas 7.4 (12), Patrick 5.5 (10), Peter 3.6 (7), Anna 2.0 (4), Rose 1.0 (2); Dominic 1.1 on 25 days |
| Ticks, by device | Kitchen tablet 2,379 · Grace's phone 542 · schoolroom PC 232 · Patrick's phone 200 · Clare's phone 102 · Anna's phone 67 · Tom's phone 50 · Dominic's phone 9 |
| Sign-ins during the two months | Kitchen tablet 1,147 · schoolroom PC 26 |
| Ticks made for someone else | 464: Lucy for Peter 148, Grace for Rose 144, Clare for Rose 105, and parents for others in reviews |

- **The family list is very long.** On a weekday the "Family" view holds 50 to 66 job rows, plus two routine rows with up to 44 steps ([Monday morning on the tablet](evidence/first-morning-tablet.png)). An eight-year-old's own list ran to 10 jobs and 8 routine steps. The app copes: no tick failed in 3,581, and every tick arrived.
- **The tablet is where the work is recorded, and where it costs most.** Each child signed in to tick their own jobs: 19 sign-ins a day, each one opening the picker of 14 faces ([screenshot](evidence/tablet-person-picker.png)). Martha and Bernadette are in it, with "Tap to enter".
- **Measured: jobs done and never recorded.** Children did 2,573 jobs and 2,200 were recorded, 41 of them by a parent's Sunday review. The other 373 cost Patrick £9.34, Thomas £6.25, Anna £4.32, Grace £3.50, Bridget £2.33, Francis £2.32 and Lucy £2.00 over the two months, at their own rates. The rates are the scenario's. The point is that a child who forgets to tick is not paid, and a monthly review of ten weekly lists catches only what the parent saw.
- **Late badges in the evening.** By 20:30 every job not ticked carries a red "+9h 30m over" badge. On Grace's phone it is a column of them ([screenshot](evidence/grace-phone.png)).

## The two months

### Anna's mocks · 15 to 19 March

Clare gave Anna time off from her pans, baths and Wednesday cooking ([screenshot](evidence/timeoff-anna-mocks.png)). The preview listed each turn and where it went: "Tue 16 Mar · Bath Peter, Rose and Martha · Anna → Grace". Wednesday's tea, Anna's alone, read "Uncovered · nobody owes this".

- **Measured: the pans rota stayed shifted for a month.** Anna's turns passed to the next person, and the rota carried on from them. From 20 March to 18 April every pans turn was one place on from where it would have been, 30 days in a row. This is exactly what the dialog says, and the family's model predicted it.
- **Inferred:** a family expects Anna to pick up where she left off. Only the turns inside her five days appear in the preview, so the month-long shift is a surprise.

### The baby · Monday 22 March

Bernadette arrived at 04:10. Dominic ran the morning and Tom was at the hospital until the evening.

- **The day list did not know forest school was off.** Twelve forest-school jobs stayed on six children's lists all day ([tablet that morning](evidence/baby-morning-tablet.png)). They went red at their deadlines and counted against March's pay: 44p across the six children. Nothing in the app says "not today" for a group of jobs. A parent could pause each job from today, one at a time.
- **Tom did the rest on his phone that evening** ([screenshot](evidence/tom-phone-jobs.png)):
  - **Pauses.** He paused four forest-school jobs from 29 March to 12 April: 28 form actions, every one saved correctly.
  - **Eight new jobs for the next three weeks.** These took 104 form actions on a 390-pixel screen, all saved first time:
    - Dominic, Anna and Patrick cooking tea;
    - the younger three taking Mum a drink;
    - Patrick's third wash;
    - three midwife tidy-ups.
- **Three jobs share one title.** "Tidy the front room for the midwife" now appears three times in the list of all chores, and "Cook tea" four times. Only the dates inside each tell them apart.
- **Adding the baby.** Bernadette joined the family on Wednesday from Tom's phone, in three actions ([screenshot](evidence/baby-added.png)). She appears in the sidebar, the sign-in picker, every person chooser in the chore form and the routine editor. Nothing marks her as someone who will not have jobs for years.

### Easter and the clocks · Sunday 28 March

The clocks went forward at 01:00 GMT, two hours before the family day turns over at 03:00. The PC's heading read Sat 27 Mar at 00:30 GMT and at 02:30 BST, then Sun 28 Mar at 03:15 BST. That is correct both times. The Easter one-offs appeared on the day ([tablet](evidence/easter-tablet.png)).

### Reviewing a week on a phone · 28 March, 31 March, 4 April

Tom reviewed three weeks on his phone. The phone has no "Previous day" button on screen. The day carousel opens from an icon button with a calendar on it and no name ([screenshot](evidence/tom-phone-review.png)). It has no accessible name: in the page's list of buttons it is blank, so the driver had to find it by its icon. Inferred: a screen reader would announce it only as "button". Tom needed it 11 times, once for each day he went back to. Otherwise the review worked: 37 actions for the week after the birth, against 31 to 36 for Clare's on the PC.

### The first payday, on a phone · Thursday 1 April

Tom paid March from his phone ([before](evidence/payday-april-phone.png), [after](evidence/payday-april-phone-done.png)). The queue fits a 390-pixel screen: "Ready to deposit · 8 · £104.30", a row per child, Select all, "Review payments". The confirmation listed each amount, and the outcome listed each payment. At the top of the page sits a "Simulated Date: April 1st, 2027" control that no parent needs.

### Granny's euros · Friday 2 April

Tom deposited €120 for nine children on the PC. The deposit form opened in USD for every one ([screenshot](evidence/euros-lucy.png)). Typing EUR into the picker and pressing Enter kept it ([screenshot](evidence/euro-picker-typed.png)), and all nine were stored in euros.

- **Two currencies show cleanly in the sidebar** ([screenshot](evidence/sidebar-two-currencies.png)). Lucy reads "£9.47, €10.00". The order varies, though: Dominic's shows the euros first.
- **"Combined, in GBP" does not combine.** Lucy's Total Balance card reads "Combined, in GBP: £9.47 , €10.00". There is no exchange rate, so the line repeats the two balances under a heading that promises one.
- **Euros make every later move ask for a currency.** At the May payday all 8 Spend-to-Save moves needed "Select currency", because each Spend held pounds and euros.

### Lucy's tenth birthday · 9 and 10 April

Clare raised Lucy from £12 to £14 a month, effective 10 April. The terms saved as version 2, from 10 April.

- **Measured:** April was settled at £14 for the whole month: £11.84 for 208 of 246 weight. The payday showed "£14.00 / period".
- **Inferred:** a family expecting the raise from her birthday would expect about £11.33, with 9 days at £12 and 21 at £14. Either rule is defensible. The screen does not say which one it used.

### A tick after payday · Sunday 11 April

In her review Clare found Bridget's change bag from 1 March, done and never ticked, and ticked it ([screenshot](evidence/late-tick.png)). No notice appeared then. On 1 May the payday showed a March correction for Bridget ([screenshot](evidence/correction-2027-05-01.png)):

> Pack the change bag for forest school, Mon 1 Mar: done after it was settled · +1 weight

The correction was £0.03: 173 of 249 weight at £8 is £5.56, against £5.53 paid. That is exact.

### Chickenpox · Peter from 12 April, Rose from 26 April

Clare entered both children's time off before the day began ([Peter](evidence/timeoff-peter.png), [Rose](evidence/timeoff-rose.png)).

- **The rotas covered Peter correctly.** His breakfast-bowl and table-setting turns went to Francis and Bridget for the week, as the model predicted.
- **The cat was fed by nobody, as far as the app knew.** "Feed the cat" is Peter's alone. It became "Uncovered · Feed the cat · Everyone is away. No weight assigned." and was on no one's list for 7 days. That notice appears only when a parent is signed in. A parent was signed in at the PC on 1 of those 7 mornings, so the PC showed it once ([screenshot](evidence/chickenpox-monday.png)).
- **The routines did not notice either.** The time-off dialog lists Peter's 8 routine steps as separate entries, next to his jobs. Clare ticked his jobs and left the steps. His steps stayed on the routine rows all week, and so did Rose's. That made 88 open steps for a child in bed with chickenpox, up to 8 a day.
- **The list is everything the child ever had.** Peter's dialog also listed "Make Mothering Sunday cards" and "Make the Easter nest cakes", weeks after both were done.

### Scout camp · 16 to 18 April

On Thursday the driver tried to enter Thomas's time off on the PC while Thomas was signed in there. A child's Settings page has no member cards, so it failed. That was the driver's mistake. A parent would have signed in first.

On Sunday night, with Thomas home, Clare tried to enter the camp for Saturday and Sunday ([screenshot](evidence/timeoff-thomas-late.png)). The preview showed his turns going to Grace, Francis and Lucy. Three of them read "Review the existing checkoff before changing this turn": siblings had done and ticked Sunday's porridge, washing-up and bin in their own turns. Save stayed disabled.

The 11 jobs on Thomas's list while he was away stayed his and undone. That cost him 58p of April's pay, against a month in which the camp was recorded.

**Inferred:** this is the second family in which a correct tick blocked time off. Here the time off is for a weekend already over, and the ticks are the reason it matters.

### Patrick comes off the pans · Sunday 18 April

Patrick's GCSEs start in May, so Clare opened the pans job and took him off it ([screenshot](evidence/rota-edit.png)). The form's assignment preview starts at 1 March. Nothing on the form mentions past days.

- **Measured: the past changed.** The driver read the pans holder for 1 to 18 April before and after the edit. 12 of the 18 days changed hands. 1 March, which the April payday had read as "Patrick, done", now reads "Anna, pending" ([screenshot](evidence/rota-rewritten-2027-03-01.png)). 3 April, which Grace did and ticked, now reads "Anna, pending" ([screenshot](evidence/rota-rewritten-2027-04-03.png)). The ticks are still in the database under the children who made them. The day list shows the job as the new holder's and not done.
- **Measured: April's pay moved.** The app now counts the new assignments as April's assigned weight. It still credits each tick to the child who made it.

  | Child | April from the morning lists | April as paid | Difference |
  |---|---|---|---:|
  | Anna | 69 of 103 weight, £16.08 | 69 of 109 weight, £15.19 | −£0.89 |
  | Grace | 254 of 305, £18.32 | 254 of 311, £17.97 | −£0.35 |
  | Patrick | 124 of 217, £13.71 | 124 of 205, £14.52 | +£0.81 |

  These are the three child-months where the app's sums differ from the payday day lists. The lists show some of each child's April pans ticks under another child's name. The app pays each tick to the child who made it.
- **Measured: March reopened.** On 1 May the payday showed two March corrections, both headed "Review time off · Assigned weight changed": Anna's "from 92 to 88", +£0.87, and Grace's "from 312 to 316", −£0.24 ([screenshot](evidence/payday-may-corrections.png)). Patrick had none. Anna's 87p was deposited. Clare skipped Grace's withdrawal, a change she had caused herself, and the Skip went through without a question.
- **Inferred from the code, not seen on a screen:** a paid month is re-checked against completions and against the weight that time off moves (`packages/data/src/chores/settlement.ts`, the settled branch). Anna's March time off is now replayed against the two-person rota, and moves different turns. That explains why March reopened for Anna and Grace, but not for Patrick, and why the label says "time off".

### The May payday · Saturday 1 May

Clare paid April on the PC ([screenshot](evidence/payday-may.png)): "Ready to deposit · 9 · £137.95", including Dominic's £16 for four mows. Corrections came first: Anna's 87p, Grace's skipped, Bridget's 3p. Then the older four split their pay on their phones, and Clare did the younger four.

## Money

| Child | Month | March | April | Total |
|---|---|---|---|---:|
| Dominic | extras only | — | £16.00 | £16.00 |
| Anna | £24 | £19.04 (73/92), +£0.87 on 1 May | £15.19 + £10 (69/109) | £45.10 |
| Patrick | £24 | £15.43 + £4 (144/224) | £14.52 + £11 (124/205) | £44.95 |
| Grace | £22 | £18.97 + £4 (269/312); −£0.24 skipped | £17.97 + £11 (254/311) | £51.94 |
| Thomas | £18 | £10.45 + £8 (169/291) | £10.95 + £5 (174/286) | £34.40 |
| Lucy | £12, then £14 | £9.47 (198/251) | £11.84 (208/246, at £14) | £21.31 |
| Francis | £10 | £6.05 (181/299) | £5.84 (170/291) | £11.89 |
| Bridget | £8 | £5.53 (172/249), +£0.03 on 1 May | £4.92 (150/244) | £10.48 |
| Peter | £5 | £3.36 (76/113) | £3.72 (61/82) | £7.08 |

The table shows chore pay with done/assigned weight in brackets, plus fixed rewards. Thirteen of the 16 child-months equal the sums from the day lists read at payday ([CSV](evidence/brennan-month-check.csv)). The other three are Anna's, Grace's and Patrick's April, explained above. Peter's April is 82 weight, not 107, because his week of chickenpox took his jobs out of the sum.

| Ledger, measured | |
|---|---:|
| Two paydays, including £69 of fixed rewards, and two corrections | £243.15 |
| Deposits: clothes money £120, Lucy's birthday money £20 | £140.00 |
| Deposits: Granny's Easter money | €120.00 |
| Withdrawals: jeans £14, revision guide £7.99, a present £6, camp £5, toy shop £12, cinema £9.50, trainers £35 | £89.49 |
| Moves between envelopes: clothes money 6, splits 16 | £176.50 |
| Balances at the end, 20 envelopes | £293.66 and €120.00 |

- **Clothes money takes two steps.** A deposit lands in Spend, the default envelope, and Clothes needs a transfer after it: six deposits and six transfers over the two months. The first transfer, made a moment after its deposit, met a disabled Confirm; the same transfer worked a minute later. Inferred: the device had not yet received the new balance, and the form keeps its currency empty until it has.
- **No fractions of a penny this time.** All 29 envelope balances were whole pennies (measured). The floating-point balances in the second walkthrough did not recur here.
- **Paid extras were simple.** £69 was won across 16 jobs. "Weed the front path" went unclaimed. Each extra showed "GBP 4 · Won by Dominic · Ready Sat 1 May" on the day list ([screenshot](evidence/rota-rewritten-2027-04-03.png)). The amount uses the currency code, not "£4".

## Problems, most serious first

| # | What | Measured | Affects |
|---|---|---|---|
| 1 | Changing a rota's people rewrites every past day | 12 of 18 April days changed hands; done jobs show as someone else's and pending back to 1 March; April pay moved up to 89p a child; paid March reopened with an 87p deposit and a 24p withdrawal, both labelled "Review time off" | Any rota change: exams, a child leaving home, a new child joining a rota |
| 2 | Time off cannot be entered once anyone has ticked an affected turn | Thomas's camp refused three times; 11 jobs stayed his | Anything entered after the fact |
| 3 | No "not today" for a group of jobs | 12 forest-school jobs on 6 lists on the morning of the birth, counted against pay | Cancelled outings, illness, snow days |
| 4 | A job only one person does becomes "Uncovered", seen only by a signed-in parent | The cat on no list for 7 days; the notice shown on 1 morning | Pets, any sole job |
| 5 | A shared tablet means a sign-in for every child, every time | 1,147 sign-ins in 61 days; a picker of 14 including two babies | Families with one kitchen screen |
| 6 | Phone layout hides the day carousel and cuts off rows | 11 taps on an unlabelled button for three reviews; titles and badges past the right edge at 390 px; "Simulated Date" on the phone payday | Parents who manage from a phone |
| 7 | Money screens assume US dollars | 16 of 16 deposits opened in USD; 2 of 2 reward currencies needed a workaround; 8 of 8 splits asked for a currency once euros existed; "Combined, in GBP" lists both | Every family outside the US |
| 8 | Routines ignore time off unless each step is ticked separately | 88 steps open for two sick children | Illness, trips |
| 9 | The time-off list is everything the person ever had | Past one-offs and 8 routine steps in Peter's and Rose's lists | Parent time on bad days |
| 10 | Identical titles cannot be told apart in lists | "Cook tea" ×4, "Tidy the front room for the midwife" ×3 | Short-term cover jobs |
| 11 | A raise part-way through a month applies to the whole month, unexplained | Lucy's April settled at £14 | Birthdays, raises |
| 12 | The routine editor shows "who" only after a step, starting with the parent | Clare took herself off both routines | Setup |

Problems 1 and 2 are about the same thing: the app works out the past from today's settings. That serves well when nothing changes, and badly when a family corrects itself. Problems 6 and 7 are plain defects. Problems 3 to 5 are design questions any large family will hit in its first fortnight.

## Interface considerations for a family like this

All inferred from what the run measured.

- **Changes should take effect from a date.** Allowance terms already have "Effective from". A rota change, a new person on a job, or a time off entered late should ask the same question: "From when?" Days before that should stay as they were seen and paid. If the past must change, the form should say how many past days and which children's pay.
- **Same-day exceptions need one action.** A "not today" for a set of jobs, or for one person's day, would have handled the birth morning. That is forest school cancelled, a child in hospital, or a day out. The time-off dialog is a planning tool. The morning of an emergency needs a two-tap version.
- **Cover should be a choice.** As in the second walkthrough, "Uncovered · nobody owes this" is the wrong answer for the cat. "Who covers Peter's jobs this week?" in the time-off dialog would put it on someone's list, and that is the list the children read.
- **The kitchen screen needs a "who's ticking?" that costs one tap.** The children have no PINs, and their ticks already record who made them. Ticking from the Family view with a tap on your own face, or keeping the last child for a few minutes, would remove most of the 19 daily sign-ins. Babies and toddlers should be able to stay out of the picker until they have jobs.
- **Fifty jobs a day want a different family view.** Grouping by person, collapsing done jobs, or a "what's left now" view would make the shared tablet usable at 7:30 and at 18:45. Those are the two times nine children reach for it together.
- **The phone is the parent's main tool after a birth.** Everything Tom needed worked on his phone: pauses, new jobs, a new member, reviews and a payday. The day carousel behind an unlabelled icon was the only real obstacle. Previous and next arrows should always be on screen, with names.
- **The family's currency should be the default everywhere.** A family that has only ever used pounds should not see USD. When an envelope holds two currencies, a transfer should default to the family's own.
- **Monthly pay fits a large family.** Two paydays in two months, each one screen of 8 or 9 rows, were the lightest part of the run. Each child's month was easy to check against the 30 or 31 day lists. Bigger, more frequent payouts would have been noise.

## Not covered

- Only the screens on the PowerSync build, in Chromium. The old InstantDB screens were not run.
- Offline, the countdown runner, calendar, task series, messages and notifications.
- Real human timing.
- **Gaps in the simulation itself:**
  - On 15 April the driver tried to enter Thomas's camp while Thomas was signed in at the PC. That failed for a reason a parent would not meet. The late attempt on 18 April is what this report describes.
  - Clare's late attempt ticked Thomas's past one-offs in the dialog as well as his regular jobs. The refusal came from three regular jobs on Sunday.
  - The first transfer of clothes money ran a moment after its deposit, before the device had the new balance. It was redone a minute later.
  - Anna's 87p correction was deposited by the driver's standing rule before the rule for withdrawals was added. Clare would plausibly have done the same.
  - Pausing a job closes the edit form. The driver then waited for an Update button that was no longer there. All five pauses saved correctly.
  - The event log's currency check read the wrong row for Granny's deposits. The database holds them in euros.
  - Each is described where it happened. The app's records and every payout check are complete.

## Records

Kept outside the repository, under `.migration/big-families/`, with the driver:

- the two months' event log;
- the simulated truth;
- the day lists read each morning and at each payday;
- the analysis.

The [evidence](evidence/) folder holds the screenshots and three CSVs. Everything here is invented and contains no family data.
