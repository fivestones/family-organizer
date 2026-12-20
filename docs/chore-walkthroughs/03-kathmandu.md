# 3 · Kathmandu, eight children and one shared tablet

**67 of 163 checkoffs came from someone else's profile.** Sixty-three were adult taps for younger children. Four were recorded by an older sibling's profile on the shared tablet. Helping was essential. Distinguishing the seven people on one row was surprisingly difficult, and a fixed reward disappeared from payday.

## The household and its plan

November 2–15, 2026, with settlement on November 16, Asia/Kathmandu. Mina runs a small tailoring business and Dev works at a school. Their infant travels with whichever parent is on pickup. They alternate packing her bag and supervising shoes, laundry and table setting. The two oldest have phones, three children share an 820 px tablet and the youngest three have no device.

I provisioned Mina alone in an empty local PowerSync database. In the web app Mina added Dev with a PIN and all eight children, then set up five Monday weekly allowances in NPR with zero delay. She created shoes, socks and water. Dev created pots, table setting, pairing shoes and the baby bag. [Parent board](evidence/big.png)

| Child | Device and modeled responsibility | Saved marks | Recorded by another profile |
|---|---|---:|---:|
| Asha, 15 | 390 px phone. Shoes and first turn washing pots. | 18 | 0 |
| Arun, 13 | 375 px phone. Shoes, second turn and optional water job. | 18 | 0 |
| Nima, 11 | Tablet first. Shoes, third turn and helps Nila. | 17 | 0 |
| Nila, 9 | Tablet next. Shoes and setting the table with Ravi. | 27 | 4 |
| Ravi, 7 | Tablet with help every third day, otherwise a parent taps. Shoes and table. | 26 | 20 |
| Ria, 5 | Parent records shoes, matching socks and an optional job. | 26 | 26 |
| Tara, 3 | Parent records putting shoes away and helping with socks when able. | 17 | 17 |
| Uma, 1 | Family profile only. Parents own the baby bag. | 0 | 0 |

Shoes count 1 each, pots 2 for that day's assignee, and the joint table job 1 for each helper. Socks and the baby bag have zero weight. Ria and Tara can get shoe XP without a base allowance. Mina and Dev each recorded seven bag completions in addition to their proxy taps.

## Daily run

The parent in the second column packed the bag and handled younger children. Unless listed as missed, all seven put shoes away and both table helpers checked in. The socks column lists only recorded participants. Counts include adult and extra jobs. The tablet switched from Nima to Nila except on Nov 5 and 11, when Nima recorded for both. Ravi used his own profile Nov 4, 7, 10 and 13.

| Nov | Parent | Pots | Socks | Exceptions and extra work | Marks |
|---|---|---|---|---|---:|
| Mon 2 | Mina | Asha | Both | All ordinary jobs recorded | 13 |
| Tue 3 | Dev | Arun | Neither | Asha hit Arun's initial, reversed it, both then checked correctly | 11 |
| Wed 4 | Mina | Nima | Both | Tara missed shoes, Ravi missed table | 11 |
| Thu 5 | Dev | Asha | Ria | Arun missed shoes, Nima tapped for Nila | 11 |
| Fri 6 | Mina | Arun missed | Both | Tara missed shoes, tablet failed during handoff and recovered | 11 |
| Sat 7 | Dev | Nima | Ria | Ravi missed shoes, Arun claimed water for NPR 40 | 12 |
| Sun 8 | Mina | Asha | Both | Mina credited Ria for pairing shoes, NPR 20. Distribution still in progress. | 14 |
| Mon 9 | Dev | Arun | Ria | Mina paid week one. Ria missed putting shoes away. | 11 |
| Tue 10 | Mina | Nima | Tara | Asha missed shoes | 11 |
| Wed 11 | Dev | Asha | Ria | Tara missed shoes, Nima tapped for Nila | 11 |
| Thu 12 | Mina | Arun | Both | Nima missed shoes | 12 |
| Fri 13 | Dev | Nima | Ria | Tara missed shoes, Nila missed table, Ravi still got credit | 10 |
| Sat 14 | Mina | Asha | Both | All ordinary jobs recorded | 13 |
| Sun 15 | Dev | Arun | Ria | Last evening, ten household profiles still visible | 12 |

## Money check

Mina saw zero enabled Deposit Amount buttons on [Sunday](evidence/cdue.png) and five on [Monday](evidence/cpay.png). Dev settled [week two](evidence/cpay2.png) the following Monday. Amounts are NPR.

| Child | Weekly base | Week one weight → payment | Week two weight → payment | Savings at settlement |
|---|---:|---:|---:|---:|
| Asha | 350 | 13/13 → 350.00 | 10/11 → 318.18 | 668.18 |
| Arun | 280 | 8/11 → 203.64 + 40 | 13/13 → 280.00 | 523.64 |
| Nima | 210 | 11/11 → 210.00 | 10/11 → 190.91 | 400.91 |
| Nila | 140 | 14/14 → 140.00 | 13/14 → 130.00 | 270.00 |
| Ravi | 70 | 12/14 → 60.00 | 14/14 → 70.00 | 130.00 |
| Ria | None | Reward absent | Manual deposit on Nov 16 | 20.00 |

The ten allowance deposits total **NPR 1,992.73**. Dev's [separate deposit](evidence/chistory.png) brought it to **NPR 2,012.73**. [Saved marks](evidence/kathmandu-marks.csv) · [Ledger](evidence/kathmandu-payments.csv). Subsequent diagnostic actions below are excluded.

## What needs attention

1. **High · Fixed rewards depend on a base allowance.** [Arun's water job](evidence/water.png) paid in full. The board said [Claimed by Ria](evidence/ria.png), but both paydays said her base was unconfigured and showed no payable period. Even after Dev's manual NPR 20 deposit, her completion's paid flag remained false. In a follow-up, Dev configured NPR 35 weekly for Ria back to Nov 2. [The same NPR 20 reappeared](evidence/retro.png) alongside NPR 35. Deposit Period actually posted NPR 55, [bringing her balance to NPR 75](evidence/double.png). These were two different payment paths for the same work. Make fixed rewards independently payable, link settlement to the exact completion and warn about ineligible assignees before saving.
2. **High · Names disappear where the tap matters.** The [phone board](evidence/initials.png) read A, A, N, N, R, R, T. The circles overlapped vertically. No full names were supplied as titles or accessibility labels. Tapping the second A on Asha's phone [credited Arun](evidence/wrong.png) with Asha as recorder. Tapping again reopened it, and the corrected checkoffs synced. Keep proxy marking, show first names, include the person and job in the accessible button name and offer “Recorded for Arun · Undo”. The [Nila filter](evidence/filtered.png) already makes the job and partner clearer, but changing user returned to All.
3. **High · One shared-device switch crashed.** On Nov 6, after Nima's checkoff, Switch User → Nila produced [a full-page load failure](evidence/crash.png) and a null `split` error. Reload restored Nila. Earlier marks survived and ten extra switches after the run succeeded. This was intermittent. A plausible path is the missing-name fallback in ChoreList feeding ToggleableAvatar while member data loads. Guard that state and test rapid handoffs during sync.
4. **High · A child can bank tomorrow's work.** In a separate check with the tablet on Sunday Nov 15, Nila filtered to herself and selected Monday Nov 16. The [Upcoming row accepted a tap](evidence/future.png). Postgres saved it as due Nov 16 and it contributed [NPR 10 toward the next week](evidence/futurepay.png). [Past rows were read-only](evidence/past.png). Decide which jobs can be done early and make an exception explicit at checkoff. No week-three payment was made.
5. **Medium · Zero delay varies by time zone.** Chicago enabled Sunday deposits, Kathmandu still showed In Progress on Sunday evening with the same Monday schedule and delay. Compare family calendar days when testing eligibility. Show the next payable local date on the card.
6. **Medium · Too much work for the supervising adult.** Five separate allowance forms, five payments per week and 63 proxy taps. Half the ten distribution cards had no configured allowance. Put children with amounts due first, include outstanding one-off rewards, and let a parent review several children together. Hide unavailable actions on the child screen. Asha's [trash tap was rejected](evidence/denied.png), but the control occupied space on every row.
