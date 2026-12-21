# Chores and allowance on PowerSync · After the fixes

[Baseline](../README.md) · [Implementation plan](../implementation-plan.md#9-new-walkthroughs-after-all-fixes) · [Roadmap](../../../roadmap.md#next-up)

**The three households ran again on empty PowerSync installations after fixes 7.7C.1–8, and the problems the baseline reported did not recur.** Each family set itself up through the app. All 261 original checkoffs were recorded again on the same day, for the same person, by the same recorder. Chicago also recorded the seven checkoffs the baseline could not. All 22 deposits went through scheduled distribution and matched the expected amounts to the cent. No deposit was made by hand, no write was refused and no page threw an error. Three small new problems turned up. The one that blocked setup is now fixed, and the other two are listed under [Still open](#still-open).

| Report | Done, baseline → repeat | Recorded for someone else | Deposits | Combined Savings |
|---|---:|---:|---:|---:|
| [Chicago](01-chicago.md) | 60 → 67 | 24 → 26 | 6 → 6 | USD 42.26 → 52.10 |
| [Bristol](02-bristol.md) | 38 → 38 | 3 → 3 | 5 → 5, none by hand | GBP 30.05 → 30.05 |
| [Kathmandu](03-kathmandu.md) | 163 → 163 | 67 → 67 | 11 → 11, none by hand | NPR 2,012.73 → 2,012.73 |

Chicago's increase is deliberate and fully accounted for. The five Monday jobs the baseline could not show add $3.84. Max claiming the van on both Saturdays, which the baseline never offered, adds $6.00. Bristol's and Kathmandu's totals are unchanged, but the money now arrives without workarounds. The app worked out Bristol's £0.62 correction and paid it once, and Ria's NPR 20 went through Distribution with the other five children.

## What each baseline finding became

| Baseline finding | Repeat |
|---|---|
| **First parent.** An empty installation offered no way to create one, so each baseline run started with a parent inserted into the database. | Each run first checked that the installation had zero members, chores and transactions. The first parent used the [setup screen](evidence/chicago-setup.png) with a one-time code. Every other profile, chore, setting, checkoff and payment went through the app. |
| **One family day.** In Chicago, Monday's jobs had no buttons, the strip skipped Nov 1 and the weekly van was saved for Monday. Kathmandu could not pay on a zero-delay Sunday. Descriptions named the wrong end date. | [Five Monday jobs, with Nov 1 shown once](evidence/chicago-first.png). The van was saved for Saturday and showed on the 7th and 14th only. [Kathmandu's first Sunday](evidence/kathmandu-sunday.png) had NPR 1,023.64 ready. Every deposit names its own period's Sunday. |
| **Corrections.** Bristol's late cat check produced a £0.63 offer the server refused, which kept coming back. Ruth used Skip and a manual £0.62. | [£0.62 due](evidence/bristol-correction.png), paid once, and [gone after reload](evidence/bristol-after.png). The next payment covered week two alone. |
| **Fixed rewards without a base.** Ria's NPR 20 never reached payday. A later backdated base paid it again, leaving NPR 75. | Ria was one of [six recipients on the first payday](evidence/kathmandu-monday.png). A backdated NPR 35 base [offered only the difference](evidence/kathmandu-difference.png), leaving NPR 55. |
| **Shared screens.** Initial-only buttons and a mistaken tap for a sibling. One handoff crashed. A 390 px phone needed 780 px of width. Tomorrow's work could be banked without warning. | [Named buttons](evidence/kathmandu-names.png), with [Recorded for Arun and Undo](evidence/kathmandu-wrong.png). All 37 tablet switches reached the right person without a crash. Home opened on the signed-in child, and phones measured 390/390 and 375/375 px. Early work [asks first](evidence/kathmandu-early.png) and counts on its due day. |
| **Parent workload.** A notification blocked the next payment for over 4.5 seconds. A pause covered one job at a time. Joint jobs and bonuses were hard to read. | Three consecutive payments took 47–197 ms. Group confirmations paid three to six children at once. One [time-off entry](evidence/bristol-timeoff.png) covered two jobs. The joint row [names the remaining helper](evidence/bristol-joint.png), and the claimed sweep [shows £2 and the winner](evidence/bristol-claimed.png). |

## Checks outside the comparison

These ran after each fortnight was settled. Their checkoffs and deposits are left out of the totals above.

| Check | Where | Result |
|---|---|---|
| Zero delay in all three zones | Chicago and Kathmandu fortnights, Bristol Nov 16–22 | Each Sunday period was payable that Sunday in Chicago, London and Kathmandu. Kathmandu still paid on Mondays to keep the baseline's payment days. |
| Monday payday, one-day delay | Bristol fortnight | [Nothing was ready on Sunday the 8th](evidence/bristol-sunday.png). Both weeks were paid on the following Monday. |
| Individual override and missed payday | Chicago Nov 16–25 | Max alone moved to a two-day delay and [showed Tuesday the 24th](evidence/chicago-override.png). Nobody opened Distribution that Tuesday. On Wednesday all three payments [were still due](evidence/chicago-missed.png), and $1.72 was paid once. Resetting Max to family payday offered no duplicate. |
| Time off across two jobs, with an advancing rotation | Bristol Nov 16–22 | One entry excused Iris from the counter and dishwasher on the 17th and 18th. The counter went Ruth → Theo → Ruth → Iris → Theo, and Iris was back on the 19th. |
| Early work | Kathmandu, Nov 15 | Cancel saved nothing. Confirm saved one checkoff due Monday, and [the next preview](evidence/kathmandu-next.png) showed 1/14 and NPR 10. Reopening it removed the credit. |
| Backdated base for a rewards-only child | Kathmandu | A NPR 35 correction brought Ria to NPR 55. The baseline had reached NPR 75. |

With these checks included, the closing ledgers were USD 53.82, GBP 45.05 and NPR 2,047.73. Each matched its envelopes.

## Deliberate scenario changes

- **Chicago** recorded the five Nov 2 jobs, which the baseline modeled as done but could not save, and Max claimed the van on the 7th and 14th. The [Chicago report](01-chicago.md#six-deposits--usd) itemizes both.
- **Kathmandu** paid on Mondays, as the baseline did, even though the zero-delay Sundays were already payable. The Nov 3 mistaken tap was undone with Undo and is left out of the counts, as in the baseline.
- **Bristol** kept the baseline's whole-chore pause for the dishwasher during the fortnight. The new time-off entry was tested in the separate week. Both children tapped the joint towels for themselves to match the baseline. Ruth's group confirmation was tested in the separate week.
- **All three** set the household time zone, which did not exist at the baseline. To save it, each parent first shortened the unused "Middle of the night" window to end at 02:59. That step is [no longer needed](#still-open).

## Still open

1. **A correction for a week that had a bonus is labeled "Fixed rewards".** Neither Bristol's £0.62 nor Kathmandu's NPR 35 contained reward money, but both summaries read "Correction · Fixed rewards". The detail below the summary showed the right figures.
2. **Kathmandu's zone was saved as `Asia/Katmandu`.** "Use this device's zone" took the older name Chromium reports. It is the same zone, and every day and payday came out right with it.

**Fixed since the runs: a new household could not save its time zone with the default settings.** The default "Middle of the night" window ran from 00:00 to 04:00, past the default 03:00 start of the family day. Settings refused the save with "Window crosses the family-day boundary" until a parent edited a window they never use, and all three households hit this. A window ending at exactly 03:00 was refused too, which is why the parents used 02:59. On 21 December 2026 the PowerSync screens [were fixed](../implementation-plan.md#implementation-log). A window may now end as the family day starts, and the stock window runs from midnight to 3 a.m. The old Settings screen has the same check and is unchanged.

Not exercised here: rapid hard reloads in WebKit, which timed out opening Money during [7.7C.4](../implementation-plan.md#implementation-log); Safari on a real iPhone or iPad; the phone app, which still runs on InstantDB.

## How the repeats ran

- **Build.** The production build of `f57977e`, which includes 7.7C.1–8 and the header fix. A copy of the [browser-test server](../../../scripts/powersync/e2e-server.mjs) started a disposable Postgres and sync service with [test-stack.mjs](../../../scripts/powersync/test-stack.mjs), switched the installation to PowerSync with [set-backend.mjs](../../../scripts/powersync/set-backend.mjs) and set `DATA_BACKEND=powersync`. No InstantDB, staging or family data was involved.
- **Starting state.** Before each household, the run checked that the installation was on PowerSync with zero members, chores and transactions. The parent's one-time code came from [first-parent-code.mjs](../../../scripts/powersync/first-parent-code.mjs). Everything after that went through the app.
- **Time.** Each browser's clock was fixed at 19:00 local time on the simulated day, from Nov 2 to Nov 25, 2026. The server used the same instant for finance requests, so settlement agreed with the browsers. Sync tokens and device activation used real time.
- **Browsers.** Playwright drove Chromium, with one browser context per device and the household's time zone in each. Laptops were 1440 px wide. Phones were 390 or 375 px and tablets 820 px, all with touch. Requests to any other host were blocked. Firefox and WebKit ran the regression suite for 7.7C.4–8 but not these walkthroughs.
- **Evidence.** All evidence was read from Postgres over a read-only connection. Each marks CSV adds the baseline's recorder and paid flag beside the repeat's. Each payments CSV lists the expected and actual amount for every settlement revision. The driver scripts are in `.migration/nov-repeat/`, which git ignores.
- **Limits.** Each household ran once, scripted, in one browser engine. Physical work, misses and their reasons are modeled. The driver found controls by test ids and labels, so the runs show that each flow works. They do not show whether a parent would find the controls. These were browser sizes, not physical devices.
