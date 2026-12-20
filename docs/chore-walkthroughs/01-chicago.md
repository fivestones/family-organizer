# 1 · Chicago, two parents and three children

**The first Monday cost the children $3.84 in modeled earnings.** Their chores were saved and counted toward allowance, but the day list gave them no buttons to mark the work. After that, the daily rotation and credit for work recorded by someone else held up well.

## Family plan

For November 2–15, 2026, Mara works at a clinic and Ben drives a delivery route. They trade evening supervision. Zoe (14) takes her phone to volleyball, Max (10) uses the kitchen tablet and Ada (6) tells whoever is nearby when she finishes. No child has a PIN. The school bag doubles as the next day's activity bag on weekends.

I ran the PowerSync production web build in Chromium with Chicago browser dates. The family and events are fictional. Actions and financial results below come from the local test app. The [empty Settings screen](evidence/empty.png) required an existing parent after device activation. I provisioned Mara alone in test Postgres. Mara added Ben with a PIN and the children through Settings. She configured Monday weekly periods in Money, with zero delay, and added the bag and van. Ben signed in separately and added the dishes and bowl.

| Job | Intended schedule | Allowance rule |
|---|---|---|
| Pack tomorrow’s bag | Each child every day | 1 each |
| Clear dinner dishes | Zoe first, then alternate with Max each day | 2 for the person on duty |
| Fill dog bowl | Ada daily | 1 |
| Wash the van | First of Zoe or Max, intended Saturdays from Nov 7 | $3 fixed extra |

## What happened each evening

Each line includes all successful checkoffs. A parent in the Ada column tapped for both of her jobs unless specified. The day is the saved due date, even when the heading disagreed. Zoe and Max tapped their own initials. Ben handled the final payout through his separate session.

| Nov | Bags recorded | Dishes | Ada's recorder | Event |
|---|---|---|---|---|
| Mon 2 | None | Missing for Zoe | None | Modeled all five jobs done. No rows on the board. Zoe selected her name on Home and saw two read-only jobs. |
| Tue 3 | All | Max | Ben | All five saved across phone, tablet and parent session. |
| Wed 4 | All | Zoe | Mara, bag only | Ada forgot the bowl. |
| Thu 5 | Zoe, Ada | Max | Ben | Max left his bag unpacked after practice. |
| Fri 6 | Max, Ada | Zoe | Mara for bag, Max for bowl | Zoe returned late. Max could credit his sister. |
| Sat 7 | All | Max | Ben | No van row for Max to claim. |
| Sun 8 | All | Zoe | Mara | Mara distributed the first week as offered. |
| Mon 9 | All | Max | Ben | No van row even on the weekday in the saved rule. |
| Tue 10 | All | Zoe | Mara | Full evening. |
| Wed 11 | All | Missed by Max | Ben | No credit for the dishes. |
| Thu 12 | All | Zoe | Mara | Rotation continued despite Wednesday's miss. |
| Fri 13 | Zoe, Max | Max | Ben, bowl only | Ada fell asleep before packing. |
| Sat 14 | All | Zoe | Mara | Second Saturday without a van row. |
| Sun 15 | All | Max | Ben | Ben distributed week two. Zoe checked both payments in Money. |

## Money check

| Child | Weekly base | Nov 2–8 recorded weight → deposit | Nov 9–15 → deposit | Savings |
|---|---:|---:|---:|---:|
| Zoe | $14 | 11/15 → $10.27 | 13/13 → $14.00 | $24.27 |
| Max | $7 | 11/13 → $5.92 | 13/15 → $6.07 | $11.99 |
| Ada | $3.50 | 11/14 → $2.75 | 13/14 → $3.25 | $6.00 |

All 60 completions had the paid flag. Of those, 24 were recorded for Ada by someone else. The six ledger rows match **$42.26** in Savings. If Monday's five modeled jobs had been markable, week one would have paid $13.07, $6.46 and $3.25, versus the actual $10.27, $5.92 and $2.75. That difference excludes both van opportunities. No child was assumed to have earned those bonuses.

## Where the family got stuck

1. **High · The board and payroll disagree about a day.** Open Chores in Chicago on Nov 2, create a daily chore starting that day and compare [the board](evidence/first.png) with [Zoe’s dashboard](evidence/homeZ.png). The header said Sunday, the carousel highlighted Monday and skipped Nov 1 around the clock change. On Tuesday the controls returned with Monday's heading. The saved checkoffs had Tuesday's date. [Distribution](evidence/due1.png) and [transaction descriptions](evidence/zhist.png) showed Saturday end dates for weeks that included Sunday. Use one civil date for the list, dashboard, carousel and pay period. Test first-day, weekly and daylight-saving boundaries west of UTC.
2. **High · Changing Start Date left the weekly weekday behind.** On Monday choose Nov 7, then Every week. The saved start was Saturday but the rule was `FREQ=WEEKLY;BYDAY=MO`. The missing Monday row is a second problem. The day list checks the UTC day and also checks the local rendering of UTC midnight, effectively requiring the job to be due on consecutive dates here. Update the default weekday when the start moves, surface the next two dates before save and use the same occurrence check throughout.
3. **High · No first parent from the empty web flow tested.** The dashboard asks for a person, Settings asks for a parent and the picker is empty. Give a verified installation owner a first-parent setup path. An imported roster would bypass this particular problem.
4. **Medium · Identity and feedback on shared screens.** Max and Zoe both landed on Mara's empty day after navigating Home. Zoe had to change the dashboard person separately from signing in. The [phone board](evidence/Zday.png) showed everyone, initial-only buttons, disabled Add Chore and trash icons. The 390 px layout measured 780 px of scrollable width. Default to the signed-in child's view, name the controls and retain a deliberate way to help siblings.
5. **Medium · Paying siblings in sequence.** The success notification intercepted the next Deposit Amount click for over 4.5 seconds. Waiting worked. Keep notifications clear of the next action and provide a compact summary of who remains.

[Saved checkoffs](evidence/chicago-marks.csv) · [Ledger](evidence/chicago-payments.csv)
