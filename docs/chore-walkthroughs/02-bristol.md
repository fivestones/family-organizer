# 2 · Bristol, one parent and two homes

**The planned absence worked. The late correction took a calculator.** Ruth could pause a job for three days without cutting Iris's allowance. After Theo remembered a missed checkoff, the app kept offering the parent a payment that the server would never accept.

## Family plan

Ruth works school catering and checks lunch boxes on weekdays. Iris (13) uses her own phone and spends the first Friday through Sunday with her other parent. Theo (8) has no phone. He checks off on a kitchen tablet, with Ruth recording for him when the tablet is unavailable. Ruth uses a laptop. The modeled fortnight runs November 2–15, 2026, in London time, with Monday the 16th for settlement.

I started with an empty PowerSync test household and provisioned only Ruth in Postgres. In the web app she added both children, configured £10 and £5 weekly from Monday with a one-day payment delay, created all five jobs and opened Empty dishwasher → Edit Chore → Pause chore. She chose November 6 as the first day away and November 9 as automatic resumption. Postgres stored exactly the 6th, 7th and 8th as exclusions.

| Job | Rule |
|---|---|
| Empty dishwasher | Iris, daily, weight 2 |
| Feed the cat | Theo, daily, weight 1 |
| Fold towels together | Mondays, weight 1 per child, joint |
| Sweep front step | November 4 only, £2 to the first child |
| Check lunch boxes | Ruth, weight 0. Created daily, marked only on school days. |

## Daily record

| Nov | Iris | Theo | Ruth |
|---|---|---|---|
| Mon 2 | Dishwasher and first towel check | Cat and second towel check | Set up pause and checked lunches |
| Tue 3 | Dishwasher offline, then reconnected | Cat | Lunches |
| Wed 4 | Dishwasher, then tried the claimed sweep | Cat and first claim on sweeping | Lunches |
| Thu 5 | Dishwasher | Fed cat in the scenario, forgot the tap | Lunches |
| Fri 6 | At other home, dishwasher absent | Cat | Lunches, verified pause |
| Sat 7 | Away | Cat via Ruth | Recorded for Theo |
| Sun 8 | Away | Cat | Reviewed the in-progress amounts |
| Mon 9 | Dishwasher back automatically, towels | Cat and towels | Paid week one, lunches, backfilled Thursday and tried paying the difference |
| Tue 10 | Dishwasher | Cat | Lunches |
| Wed 11 | Dishwasher | Cat via Ruth | Lunches and proxy tap |
| Thu 12 | Missed dishwasher after rehearsal | Cat | Lunches |
| Fri 13 | Dishwasher | Cat | Lunches |
| Sat 14 | Dishwasher | Missed cat, adult covered | No checkoff |
| Sun 15 | Dishwasher | Cat | Waited for Monday's payout |
| Mon 16 | Settlement only | Settlement only | Paid week two, cleared stale period, deposited adjustment |

## Money check

| Child | Week one | Week two | Manual adjustment | Final Savings |
|---|---:|---:|---:|---:|
| Iris | 9/9 → £10.00 | 13/15 → £8.67 | — | £18.67 |
| Theo | 7/8 → £4.38 plus £2 | 7/8 → £4.38 | £0.62 | £11.38 |

The final 38 marks include ten unpaid, zero-weight adult checks. Theo's November 5 mark was absent at first payout. A later Skip set its paid flag without moving money. The separate deposit is visible in [History](evidence/bhistory.png). The distinction matters when auditing the [marks](evidence/bristol-marks.csv) against the [ledger](evidence/bristol-payments.csv).

## Findings and proposed changes

1. **High · A paid week keeps coming back.** After [Monday’s payout](evidence/bdue.png), Ruth selected Nov 5 in the date strip and used Parent Backfill. Nov 2–8 returned showing 1/8 and £0.63, even displaying “Edited from £0.63” without an edit. Deposit Period returned [Period Already Processed](evidence/bresult.png) and moved no money. Next Monday, Deposit Amount handled just the new £4.38 and [left the old offer on screen after reload](evidence/bafter.png). The duplicate protection held. The proposed correction was a penny too high because £5 × 1/8 rounds to £0.63 in isolation, while £7.00 owed less £6.38 already paid is £0.62. Ruth used Skip on the stale period and manually deposited £0.62 with a description. Show original earnings, amount already distributed and the rounded net adjustment together. Link the correction to the paid period.
2. **High · Ledger descriptions ran a week ahead.** The deposit for Nov 2–8 said it covered periods through Nov 15. Week two said Nov 22. Both dates are the end of the in-progress week shown beside the payable one. Use only periods included in the transaction. The ledger sums were correct.
3. **Medium · Pausing works one job at a time.** The [Friday board](evidence/pause5.png) correctly omitted the dishwasher and Monday restored it. The entry point was inside Edit Chore. A parent with five separate assignments would have to repeat that process. Offer a member absence with an affected-jobs preview and explicit options for shared jobs.
4. **Medium · A joint task still needs two acknowledgments.** [After Iris checked towels](evidence/joint1.png), Theo still needed to tap for himself. Full credit for each was correct. In the family list, show both names and who remains, with a parent action for both when appropriate.
5. **Lower · The bonus is hard to price from the list.** The [claimed step](evidence/claim.png) showed 0 XP and the winner. A physical tap on the other disabled-looking initial explained who had completed it. The £2 appeared in distribution. Show the fixed amount alongside the job before children decide.
6. **Worth preserving.** The disconnected phone showed Offline and accepted the dishwasher check. There was no server row for that day while disconnected. It appeared on reconnection without a second tap. The three excluded days reduced the denominator by six, and the one-day delay kept Sunday in progress until Monday.
