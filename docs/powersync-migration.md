# Moving from InstantDB to PowerSync

**Date:** 2026-10-12
**Status:** Done on December 28, 2026. The app runs on PowerSync at its live address, and the InstantDB version is deleted. What is left is in the [roadmap](../roadmap.md#scope-7--the-move-to-powersync).
**Roadmap:** [Scope 7](../roadmap.md#scope-7--the-move-to-powersync).
**How to read this:** the [log](#implementation-log) is the record of what was done. The sections after it are the plan as it was written, before and during the move, and speak of the InstantDB version as if it were there. [The cutover protocol](#the-cutover-protocol) is kept up to date, because the app still works by it.
**Measured against:** commit `a4aed13`. The counts below were taken from the code on that commit, not estimated.

---

## Implementation log

Record each completed phase here, newest first, in the prose style the audits use: what was built, what the work showed the plan had wrong, and what was left.

- **2026-12-28 — Phases 8 and 9: the live app is on PowerSync, and InstantDB is out of the code.** David asked for the whole move, and said that he was the only one using either address, so that time away was no problem.

  **What the plan had that was not needed.** It was written for a family in the middle of using the old app: the readiness build on every device weeks ahead, a freeze, a rehearsal against a self-hosted InstantDB. With nobody there, the old app was stopped and the new one started. The data came from staging and not from InstantDB, since staging had held everything since December 27 and the family's newer entries too.

  **Rehearsed first, on a copy of staging's data,** with every migration applied. Then the new app was set up beside the old one on the live server, with its own Postgres, sync service and file storage. All 71 tables were the same row for row in staging and in the live database before the live one took its migrations, and all 396 files were the same by their SHA-256. The live copy was given an identity of its own, so that no device takes one copy's data for the other's.

  **The switch took 21 seconds**, from stopping the old app to the new one answering at the live address. Checked from outside: the health report with nothing asking for attention, activation, the pages, a sync token, a full first copy of a parent's data in 1.8 seconds, six PDFs through signed links, and the sync service's WebSocket through nginx. The Apple calendars came in with the password saved before, 13 new events and 18 changes, and staging no longer asks Apple.

  **Backups.** The live server dumps the database and copies the files each night and keeps a week. feynman fetches them afterwards with a key that can only read that folder. The first one was restored into a throwaway database there and counted.

  **Going back** is a file of nginx's, and two containers that are stopped and kept, until David says that they can go. What is entered in the new app since would stay there.

  **InstantDB left the code in three commits,** some 125,000 lines: the old pages of the web and the phone, everything only they used, the routes for InstantDB's tokens, its schema and permissions, and its packages. The pages under `app/sync/` are now in `app/`, and the phone's in `mobile/app/(family)/`. The column that said which backend to use is gone (`0031_one_backend.sql`), and with it the setting `DATA_BACKEND`. A server with no database stops and says so. `scripts/migrate/` stays, with the schema it reads by, for other people's copies. The tag `last-instantdb` marks the commit before.

  **What the removal turned up.** The app could no longer be started for development without a database, so `npm run dev:stack` starts it on a throwaway one. The browser tests still set the column that had gone, so every one of them failed at first; they no longer do.

  **Both sites run the version without InstantDB** since the same evening: st.dat.im was away for 18 seconds and fam.dat.im for 22. Each time the new version first ran against a copy of that site's database, and no table's row count changed but the list of migrations. Before that the unit and integration tests, the live sync tests (38) and the browser suite passed: 111 in Chromium, 108 and 3 skipped in WebKit, and 110 in Firefox, whose one failure was the browser taking 50 seconds to open a tab; that test passed three times by itself.

  **The iPhone's app** is built from the same code and installed on David's iPhone. In a simulator, on a throwaway server, it was activated, synced, and opened Today, Chores, the Calendar, More and the countdown. The other pages have not been looked at since they moved, and nothing has on the phone itself.

- **2026-12-28 — Phase 7, the rest of the phone's More tab: Allowance Distribution and the task series pages.** Every page of the phone is now built on PowerSync, and the page that said one had not been moved is gone.
  - **The phone can pay allowances.** The old page only showed what a payment would be. The web's page and the phone's now draw from one hook, [`usePaydayDesk`](../lib/payday/usePaydayDesk.ts): the periods, the sums, the questions asked first, paying and correcting, and trying again under the same request so that nobody is paid twice.
  - **The task series manager and the review are the web's lists.** How a series is going is worked out once, in the [data layer](../packages/data/src/tasks/overview.ts), and so is which chore's days say that a task is late. The review approves what was handed in, with a grade or without, and puts a late task out of the way until a day.
  - **The editor saves by itself,** a moment after each change and when the page or the app is left. The old one had a button. While nothing is unsaved it shows what the database has, so a page left open does not write over what someone changed on the web. A task that has updates, files, fields or notes is not deleted without asking.
  - **Its tasks move with what is under them.** The old page moved one line at a time, which left subtasks under the wrong heading.
  - **Fixed on the web too:** "Show noted tasks" in the review showed nothing more, because the list of what needs attention left noted tasks out whatever was asked. The old page still has it.
  - Checked over a local database with React Native stood in for, and payday in three browsers. Nobody has looked at any of these pages on a phone.

  **On staging.** Staging went from `76b2168` to `94603be` of the branch `staging-calendar` in the night of December 28, with everything in the entries of December 27 and 28 on it, and still without the readiness build and its migration 0030. The new version first ran against a copy of staging's database. A backup and a dump were made, the app was away for 19 seconds, the row counts were the same before and after, and the sync service took its new rules. Before that every unit and integration test, the live sync tests (38), and the browser suite in Chromium, Firefox and WebKit (111 each, 3 of them skipped in WebKit) passed, two of the tests after faults of their own were put right. The iPhone's build starts in the simulator; the pages under More have not been looked at there.
- **2026-12-28 — Phase 7, the phone's More tab: its menu, Settings, Family Members, Routine Markers, Files and Dev Tools.** The old pages, on PowerSync, with their developer's notes put into plain words.
  - **Family Members can change the family.** The old page only listed it and said that the rest was next. A parent adds someone, changes a name, role, color or place in the order, sets a PIN, logs someone out everywhere, or removes them, by the same rules as on the web. A photo is chosen from the phone's own, cut square, and made into the three sizes by the phone.
  - **A photo and a PIN need the server, and a new person's name does not.** When the photo or the PIN is refused, the sheet stays open and says why, the person stays saved, and pressing the button again goes on from there without adding them twice.
  - **Settings has more than it had:** the currencies, as on the web, and changing and deleting grade types. The list of every stored setting as raw text is gone. What is only on the web: payday, the household's schedule and time zone, how the countdown runs, the dashboards, and the list of devices.
  - **A request to the server can carry files and can say how long to wait** (`ServerRequest`). The phone gave up on any answer after ten seconds, which is too short for a photo, or for what the server has to ask Apple first.
  - **Found on the way:** the web's settings said that the choice of Apple calendars saves by itself, and nothing saved it. The old page has the same fault, and keeps it.
  - **Tested** over a real local database with React Native and the server stood in for. The photo picker has not been used on a real phone, and nothing here has been seen by eye.

- **2026-12-28 — Phase 7, a kid's withdrawal waits for a parent, and the transactions show the running balance.** David asked for both after trying Finance on his iPhone, and for the web and the phone to have the same rules.
  - **A withdrawal that a kid makes from their own envelope waits for a parent to agree,** since a parent is who hands the money over. On the phone a kid could not withdraw at all, and on the web it went through at once; now both let them ask. The money is out of the envelope from the moment they ask, so it cannot be spent twice, and `withdrawal_approvals` (migration 0036) says that it waits. A parent agrees or declines, with a word of why if they like, and whoever asked can take it back. Declined or taken back, it is put back by a ledger row of its own, `withdrawal-returned`, into the same envelope, or into the default one if that has been deleted since. The ledger is still never changed, and still comes to the balance. A parent's own withdrawals, from anyone's envelope, are done at once as before.
  - **The first answer counts.** The same answer again changes nothing; a different one is turned down with the name of whoever answered first. The table is the server's: a device reads it, and asks for an answer through the finance route.
  - **Every parent is told above whichever page they have open,** on the web and the phone, with a button that opens what waits. It is on the person's money page too, where the kid sees it. In the transactions a withdrawal says what came of it: waiting, agreed to, declined and why, or taken back.
  - **Each transaction shows what was held after it.** For one person it is the total of all their envelopes, or, with one envelope chosen in the new filter, what that one held. It is counted back from what there is now (`balancesAfter`), so the latest line always agrees with the balance on the screen. Counted by script on the newest export, every balance came to the sum of its ledger, and every transfer had both its sides. For the whole family together no balance is shown.
  - **Tested** against the real finance route and Postgres, over real local databases on the web's page and the phone's, and with a kid and a parent on two devices in three browsers. Not seen on a device by eye.

- **2026-12-28 — Phase 7, events in plain words understand much more, and repeat by the weekday of a Nepali month.** David listed what [the field that takes an event in words](../packages/data/src/calendar/typed.ts) had not understood, and said that it should be much smarter.
  - **What it reads now.** A day of the month in many more orders and forms: "the first Saturday of the Nepali month", "on the first day of every Nepali month", "every month on the last Friday", "the 1st and 15th of every month", "the first Saturday of every Magh". "On the Nepali calendar", "BS" and "of the Nepali month" may come anywhere, and "of the month" by itself means every month. Days left out: "every 3 days but not on Saturday", "every weekday except January 5". Several times a day: "every two hours", "every 2 hours from 8am to 8pm", "twice a day", "at 8am and 8pm". Whom it is about: "Eli has a game" is the event "Game", for Eli, and "I have a meeting" is for whoever types it.
  - **What was decided where words can mean two things.** "Every two hours" with nothing about days is for that day only, from the next full hour. With "every day" or an end it goes on around the clock. A name that only begins the title, as in "Eli dentist Friday", marks Eli and stays in the title. A birthday or a party of someone's marks nobody, since it is mostly for the others.
  - **An event can keep to a weekday of the Nepali month,** its first to fourth or its last, chosen under "Keeps to" on the web and the phone or said in words. The event's rule stays a plain "every month", and its Nepali date is written `2083-10-sat-1`, which the database's check now takes (`0035_nepali_weekdays.sql`). It moves, changes for one date or for the later ones, and follows a corrected calendar like the other Nepali dates.
  - **Events several times a day are new to everything that edits one date.** Removing or changing "this one" took the whole day before, because a date taken out of an event was matched by its day. Now it is matched by its time where an event is on more than once a day. When the first time moves, the others move with it.
  - **A fault this found in the web's form.** It read every rule that begins "every so many days" as only that, and dropped the days of the week from it when the event was saved. It now keeps the rule, and says it in words.
  - **The example in the empty field** is another each time and has the first names of the family's own children in it, read from the device. [A test](../test/unit/packages/data/typed-events.node.test.ts) holds each example to being understood in full.
  - **Measured.** 180 cases of words in the unit tests, among them each sentence David sent, and the forms on both platforms over a real local database. What the phone's form looks like has not been seen on a phone.

- **2026-12-27 — Phase 7, an answer to a task is not lost, on the web.** Three faults, found while reading how tasks work and then shown by running them. Once a parent had asked for changes, the answer boxes opened empty. An answer half written was gone when the page was left, and also when anything about the task arrived while it was being written. And pressing Update and then Submit moved the first save's answers into the second, which emptied the first.

  [What a form shows and what it saves](../packages/data/src/tasks/answers.ts) is now one set of rules for the web and the phone, where the last two were already right. The boxes open on each field's latest answer. Handing in sends every answer, and any other step only what was changed, each as a new answer beside the old ones. Answers not saved yet [stay in the browser for a week](../components/sync/tasks/unsent-answers.ts), for whoever wrote them, and they stay when a save fails.

  **Two things follow from it on both.** Answers saved one at a time now count together towards checking off the chore. And a parent who answers for a child and hands it in sends the child's other answers along. Answers that were moved before this cannot be put back.

- **2026-12-27 — Staging holds the family's data, is backed up every night, and can import from Apple again.** David said that all the data is in staging and that its functionality and content are to end up at the live address. So the move copies from staging, and a fresh import from InstantDB would lose what the family has done since.

  **Compared, record by record.** A new read-only copy of InstantDB against staging, through the import's own mapping. Nobody had entered anything in the old app since the copy of October 12; only its import from Apple calendars had gone on. Missing on staging were 13 events and changes to 18 from that import, one event deleted there on purpose or in a test, and what had belonged to one child, who was removed and added again on staging in October. The 158 rows held back in October are still held back. Every uploaded file is there.

  **The child's things are back** on the new record, in one transaction that stopped unless each count was right: a chore, two checkoffs, two events, two conversations, four dashboard cards and eight places in the history. The checkoffs have the ids the app itself would give them, and the conversation between two people has the key it is looked up by. Compared again afterwards, only the Apple events are missing.

  **Backups.** The nightly script dumped the database and passed over the photos and attachments, which the database only names. `fo-backup-files` copies them. On feynman a systemd timer of David's own user runs the script at 02:30, into a folder on another disk than the app's, and keeps 60 days of dumps. Run once through the timer's service: 9 seconds. That dump, restored into an empty Postgres, gave the same 70 tables row for row, apart from the two the backup and the import had written to since.

  **Apple calendars.** The worker had been switched off on staging since before Settings and the calendar were built there. It runs now. The saved Apple password was encrypted with a key that only the live server has, so staging cannot read it: the account is marked as wanting its password, and nothing is asked of Apple until it is entered.

  **Left for David.** **(you)** Enter the Apple app-specific password in Settings on staging. **(you)** Say where a copy of the backups goes off the machine. Until then `/api/health` keeps asking.

- **2026-12-27 — InstantDB is closed to further work.** David: "We are all done with instantdb, as it is closing, and we are using powersync only." This ends the one exception the plan had, that a fix could go into an old screen when the family could not wait for cutover.

  **What had gone into it.** The December audit's fixes for wrong PINs and for a failing Apple calendar were made in both versions, and the readiness build ran on both. All of it is in the PowerSync version, so nothing has to be carried over. The pieces that serve InstantDB alone have their counterparts there: the local database's upload queue does what the journal of unconfirmed changes does (`packages/data/src/instant/journal.ts`), and the app's own frames and Settings page have the notices and the device list that `InstantAppNotice` and the old Settings page were given. They are deleted with the rest in [Phase 9](#phase-9--cleanup).

  **What changed in the documents.** `CLAUDE.md` and `AGENTS.md` open with the rule and describe the PowerSync version only; most of both was a guide to building on InstantDB. The `instantdb` skill says not to use it. Each reference document that describes the old version says so at its top. Two roadmap checks on the hosted InstantDB app were dropped.

  **Left for David.** [Phase 8](#phase-8--rehearsal-and-cutover) was planned with InstantDB taking part: the readiness build deployed on it weeks ahead, and a rehearsal against a self-hosted copy. Both wait for his word.

- **2026-12-27 — The browser tests keep their files to themselves.** The first browser test that sent a picture in a message put it in the family's own file storage. The test stack has had a storage of its own since October, but [the script that starts the app for the tests](../scripts/powersync/e2e-server.mjs) read only settings whose names are all letters, so it passed over `S3_ENDPOINT` and the rest. The app then took them from the `.env` that the build copies beside it, which is for the family's storage. Each run of `files.spec.ts` had been putting a small `packing-list-….txt` there too.

  **Nothing was read or removed.** The tests only add files, and only the button on the Files page deletes any. The files left behind are for David to say what to do with.

  **Now** there is [one reader of those settings](../scripts/powersync/test-slot.mjs), the build's copy of `.env` is taken away before a test server starts, and a server without a storage of its own does not start. The throwaway storage answers the test pages, which it had never been asked to do.

- **2026-12-27 — Phase 7, Messages: groups, voice messages, more reactions and urgent ones.** From David's round on the iPhone.

  **A group nobody named is called by the others in it, once.** The server had written everyone's names in its title, and someone in one of them has since left the family, so the title no longer matched and both were shown. A title that has all of its people in it is now [taken for no name](../packages/data/src/messages/display.ts), and the server leaves a new one empty.

  **Anyone in a group can name it and add people**, under "Name and people". Whoever is added has everything said before, which it says as they are chosen, and one thing to read. Nobody can be taken out, as David would rather start another group. What was done stands in the conversation as a line of its own: "Dana added Fay".

  **Holding the microphone records a voice message**, and letting go sends it. Sliding left throws it away, and sliding up goes on without holding. It stands where Send is while there is nothing to send. The phone records AAC. A browser's own recording is made into a [WAV file](../components/sync/messages/voice-file.ts), since each browser records in a way of its own and an iPhone cannot play some of them. One can be five minutes long, which is then just under the 10 MB a file may be. The phone's recordings, those for tasks too, were put up as `audio/m4a`, which none of the three browsers says it can play; they are `audio/mp4` now.

  **Urgent messages get through quiet hours** and are not gathered with the rest, unless the conversation is muted. **48 more reactions** are behind the "…" after the usual ones.

  **An unsent message's files are kept by their bytes.** WebKit refused to keep a file as it is in a private window, so a picture waiting to be sent would have gone with the page.

- **2026-12-27 — Phase 7, a message with no connection goes by itself.** David asked for it: written in airplane mode, a message said "Not sent", to be tried again or thrown away, and on the web it was gone once the page was closed.

  [It now waits](../packages/data/src/messages/outbox.ts): "Not sent yet. It sends when you're back online", with Delete beside it. It goes when the connection is back, when the app comes to the front, and otherwise now and then, up to a minute apart. Those of one conversation go in the order they were written, whichever page is open. The same holds while the server is restarting or not taking changes. "Not sent" and Try again are left for what the server refuses, with its reason.

  **It is kept on the device with its files**, in the browser's IndexedDB and beside the app's own files on the phone, by whoever wrote it. It is sent only as them: someone else who logs in on the same device does not send it, and it goes when its writer is back. It carries the same nonce however often it is tried, so it arrives once.

- **2026-12-27 — Phase 7, a login shows what the last one left.** From David trying the faster logins on staging: did a person's data have to be emptied from the browser at every logout?

  **It no longer is.** What is kept, until when, and what that means for someone with the browser's own tools is in [One database per person](#one-database-per-person). [The session manager](../packages/data/src/session/manager.ts) is the phone's and the web's, so both keep it.

  **With it went three things he met on the web.** Changing person said "This profile is unavailable" for a second: it is now said only after eight seconds in which the profile has not come, and "Loading your profile" before that. The likely cause, which was not caught happening, is that the browser's shared sync worker still called an emptied database synced. Finance forgot whose page was open at a login: [the person is in its address](../components/sync/money/FamilyAllowanceView.tsx). And a form that takes money out chooses the envelope by itself where only one holds any, on the phone too.

  **Not reproduced.** He also had to reload the web for the notice about corrected Nepali dates, after logging in as the other parent. The same steps showed it with no reload in Chromium, Firefox and WebKit, on this build and on the one before it. When he tried it, staging still made each login wait for everything it downloads, and the notice is among that. The steps are now in [the browser tests](../e2e-sync/calendar.spec.ts).

- **2026-12-27 — Phase 7, nothing on the device is waited for.** David logged in on the web's Messages and waited one second for them, and once more than five. Measured in a throwaway stack with as many rows as the family has, on his Mac, with no network between:

  | | Log in → messages, before | after | Open the page again → messages, before | after |
  |---|---|---|---|---|
  | Chromium | 0.69–0.79 s | 0.29–0.31 s | 0.44–0.55 s | 0.18–0.20 s |
  | Firefox | 0.74–0.84 s | 0.32–0.33 s | 0.64–0.74 s | 0.46–0.51 s |
  | Safari on an iPad (simulator) | not measured | not measured | 0.8–2.1 s, or never | 0.36–0.40 s |

  **Where it went.** Logging out empties a person's database, so [each login downloads everything again](#one-database-per-person), some 4,900 rows, and nothing was shown until the last of them. Seven in ten are the history. On every opening of the app, React held the first screen back for 300 ms: it was loaded with `next/dynamic`, and React shows what comes out of a Suspense boundary no sooner than that. And it asked the server which data to open, and told it of ended sessions, before showing what it had.

  **What is done.** [The streams have priorities](../powersync/sync-config.yaml): people, settings and messages first, the family's days second, the history last. A read [waits for its own tables](../packages/data/src/powersync/live.ts) and no others. A person's database is opened while they type their PIN, and whoever was there stays on the screen until it holds the first part, three seconds at most. [The app is loaded without Suspense](../components/sync/PowerSyncFrame.tsx), starts from what the server said last time, as the phone did already, and opens the page again if the server now says other data. A page that is told so while it is open marks what it kept as old, so that the next one asks first and starts once. Ended sessions are told of beside everything else. A lost connection is tried again after one second, not five. "Loading" is only said once something has taken half a second. The order of arrival and the retry are the phone's too.

  **A fault it brought to light.** In Safari, leaving the app's page for another of its pages by an address or a bookmark, without reloading, left the new one at "Starting…" for as long as it was open. Safari keeps the page that was left, frozen, for the way back to it, and with it the lock on the local database. The app's pages are now sent [`Cache-Control: no-store`](../proxy.ts), and over `https` Safari then keeps none. Seen on an iPad simulator both ways: with the old header it hangs, with the new one it opens.

  **Found on the way.** A wrong PIN leaves the dialog open, with the field empty and ready; it used to close. A start that fails has a button to try again. The live tests always used the first test stack, whatever `SYNC_TEST_SLOT` said, and so could empty another run's tables; they keep to their own now. The rules matrix has the table for a correction left to another parent. On the web, a message still being sent when its page is closed is lost: the page alone holds it, where the phone keeps it. That is not changed here. A device that loses its network in the moment between a login and the last part shows "Loading" for what it was not given, and its badge says "Syncing" until all of it is in.

  **The five seconds** were not reproduced, and staging's sync log does not say when a page was drawn. That afternoon the same Mac was also building the app and running its tests, and a client whose connection failed waited five seconds before the next try. Either would do it.

  **Not covered.** Playwright's WebKit takes 3–4 seconds for a login and up to 7 for a reload. With its optimizing compiler turned off a reload takes 0.34–0.39 s, so that is the compiler at work on the database engine, and Safari in the simulator does not show it. A real iPad was not timed. The server was on the same machine: each trip to a distant one adds to a login, and nothing to opening the app again.

- **2026-12-27 — Phase 7, the phone's Finance.** [The tab](../mobile/src/powersync/finance/Finance.js) is the old one on the data layer: what the family or one person holds, the five actions, what each is paid and when, the envelopes, and the transactions. It is reached from the tab bar and from Today's balances, as before.

  **What is put right.** The old tab asked for a currency by its letters every time: now it asks only where an envelope holds more than one, and a deposit picks from the family's, or any other by its code. It began a transfer on the first envelope that was not the one it came from, which could be someone else's: now nothing is chosen unless there is only one. It would not delete an envelope with money in it: now it asks where the money goes, and which is the default after. A transfer between two envelopes in sight was listed twice, once each way: now once, as neither a gain nor a loss. After a change it showed the old balance until the new one came: now it says it is waiting for it.

  **What cannot be done yet, and why, is said by the button**, which is at the top of the sheet where the keyboard does not cover it. The rules are [the web's](../lib/money-asked.ts), moved to where both apps read them.

  **What the old tab only promised** on a card at its foot is there: older transactions, one currency at a time, and all the money as one figure, by the last exchange rates. An envelope can be changed on the phone too, by tapping it: its name, its goal, and whether it is the default.

  **Two differences from the web are the old tab's own.** A child cannot withdraw their own money on the phone, and can on the web and by the server's rules. And money for someone else goes into whichever of their envelopes is chosen, where the web always uses their default.

  Tested over a local database with React Native stood in for: [20 cases](../test/dom/mobile/finance.dom.test.tsx). Not seen on a device yet.

- **2026-12-27 — Phase 7, Messages like Signal, on the web and the phone.** David asked for both to look like Signal, and nearly exactly so. Both screens are written again, over the same reads and writes, so they are no longer copies of the old ones.

  **What there is to see is the conversation.** A message is a bubble. Its writer's face and name are on the first and last of a run, and its time is on the last. Everything that can be done with it is out of the way until asked for: on the phone by holding it, or by pulling it to the right to answer it, and on the web beside it under the mouse, or by a tap on a touch screen. The list shows what was said last, by whom and when, and how many messages are unread. On an iPad and a wide window the list is beside the conversation.

  **What was sent is shown where it is.** A photo is in its bubble and opens over the screen, a recording plays in its bubble, and the phone fetches one only when it is asked to play it. Other files show their name and size, and open as before.

  **One way to begin.** "New message" is given one person, or several for a group, whose name is optional. The separate buttons for a group, the family and the parents are gone, since those two threads are always in the list. An unnamed group goes by the others in it. The server titles it with everyone's names, and the phone showed that title with the same names under it in another order: that is why David saw them twice.

  **Asking for an acknowledgment** is under the flag beside the field, for parents, with a line on what each choice does. The message then says "Please acknowledge", has the button for those asked, and says how many have pressed it. It was there before, as "Needs ack" behind the plus on the phone.

  **A message on its way** is in the conversation at once, by [the outbox](../packages/data/src/messages/outbox.ts) both apps share. One that could not be sent says so and can be tried again, as the same message, or discarded. The phone keeps it while the app is closed. The web did show a message at once, but took it away again until the server had it, and lost its words when that failed.

  **What both say is in one place**: [how a conversation is laid out and named](../packages/data/src/messages/display.ts), for the pages, the dashboard, Today and the notices. The live app keeps its own.

  **Left out.** "Mentions" and "Watch" as ways to be notified of a thread: nothing in either app acted on them, so there is "Mute" and "Unmute". **Now reachable.** An archived conversation, which could not be found again on the phone.

  **Checked.** The web's list, sending, reading, answering, changing, deleting, a group, files, scrolling back and what is sent offline, in Chromium, Firefox and WebKit. The phone's in component tests, with React Native stood in for. **Known.** How the phone's looks, and how pulling and holding a message feel, are still to be seen on one. How important a message is changes nothing about when somebody is notified of it, as before.

- **2026-12-27 — Phase 7, the notice about corrected dates, and the phone's calendar on its side.** From David trying both on staging.

  **The notice was out of sight on the web.** It was at the top of what scrolls, and going from a page that had been scrolled to another keeps the new page's top in sight and scrolls the notice away. It is now [between the header and the page](../components/sync/PowerSyncApp.tsx), and stays there. The calendar fits itself to the room that is left.

  **A parent can leave it to another.** Beside "Confirm" is "Leave it to" and the other parent's name, or "the other parents" where there are more. It takes the notice away for the parent who presses it, and the others are told who has seen it. One of them confirming takes it away for everybody. If every parent leaves it to the others, all of them have it back, with only "Confirm". Who left what is in [a table of its own](../db/migrations/0034_nepali_corrections_left.sql), which only parents get, and where a parent can only write for themselves.

  **The day's events in the month view have a handle**, on [the phone](../mobile/src/powersync/calendar/DayPanel.js). Under the weeks it is pulled up and down, and more or less of the calendar is shown over it. On its side the phone has it between the weeks and the day, and the weeks' columns grow and shrink. Pulled all the way it goes, leaving the handle, and a tap on the handle does the same. Each way up keeps its own size. On its side the day now begins at a bit over a quarter of the width, where it had nearly half.

  **Only the end with the island is kept clear.** An iPhone on its side says to keep clear of both ends alike. [Which one has the island](../mobile/src/powersync/calendar/sides.js) is known from which way the screen is turned, which comes with the motion sensor's readings, listened to only while the calendar is on its side. The other end keeps ten points. Until the sensor has answered, or if it does not, both are kept clear.

  **The days of the day view are told apart** by a darker line, which now runs through the days' names too, and today has a light tint.

  **Checked.** What a task brought forward and not finished does was asked too: it is back on the day it was always for, and is late only after that day, which now has a test. The notice stays in sight, and is left by one parent and confirmed by another, in Chromium, Firefox and WebKit. The handle, its sizes and the free end are in component tests with React Native stood in for. **Known.** How the handle feels, and that the sensor says which way an iPhone is turned, are still to be seen on one.

- **2026-12-27 — Phase 7, the phone's Messages.** [The tab](../mobile/src/powersync/messages/Messages.js) is the old one on the data layer: the family's threads, conversations between two, groups, discussions of a series, files, reactions, answers, acknowledgments, pins, a parent looking in, who is there and who is writing, and how each person wants to hear of messages.

  **Faults of the old tab, not copied.** "Back" went straight to the first thread again, so the list could not be seen. A thread opened at its oldest message. The keyboard covered the box to write in. An open thread was marked read while another tab was in front. A message whose answer was lost could be sent twice. Changing a quiet hour saved every key on the way to it.

  **Different from the old tab.** It opens on the list, or on the thread another tab asked for. [A thread](../mobile/src/powersync/messages/Thread.js) opens at its newest message, stays there as others come, and reads further back as its top is reached; its search looks through all of it. [The box to write in](../mobile/src/powersync/messages/Composer.js) is one line until there is more in it, with files and importance behind a plus, so that some of the thread can be seen over the keyboard. A message says whether it is urgent or an announcement, whether it was edited, and who acknowledged it, as on the web. Removing one asks first. Only what someone may do is offered: a parent looking in reads, takes down, and joins to do more. Times are picked and not typed. With nobody logged in, it is where to log in.

  **New messages are told** by [a notice of the phone's own](../mobile/src/powersync/messages/MessageNotices.js), at once or together, as each person has set, by [the rules](../lib/message-notices.ts) that the website now uses too. The old phone app had this, and it did not work as meant: what it compared was when a person last read a thread, so a notice came for reading and not for a message. Now it is the newest message. One in the thread on the screen is not told. Those kept back are one notice given to the phone for later, which leaves out what was read or removed since. Pressing a notice opens its thread. The phone asks for leave to notify when Messages is first opened, and not when someone logs in.

  **The phone's code is linted now** as part of `npm run lint`. It had rules that nothing ran. Putting this on the staging branch showed why they matter: a merge there had left Tasks using a name it no longer had, which would have stopped that tab in the next build. The type check does not see that in JavaScript.

  **On the iPhone** since December 27, 2026, with everything of that day before it. Staging's server is at the version before this one, from which it does not differ in anything the phone uses.

  **Checked.** Component tests draw [the tab](../test/dom/mobile/messages.dom.test.tsx) and run [the notices](../test/dom/mobile/message-notices.dom.test.tsx) over a real local database, with React Native, the phone's notices and the server stood in for. The server's side has its own tests, which the web's Messages already had. **Not checked:** how it looks, how it moves with the keyboard, and the notices themselves, on a device.

  **Known.** Putting a thread away and how much each may interrupt are still set on the web only, as before. A phone hears of a new message only while the app is running: when it is closed, or has been in the background for more than a moment, the notice comes once it is opened. The old app was the same. It gave the server an address to send notices to, and nothing on the server has ever sent one.

- **2026-12-27 — Phase 7, a child does the next day's tasks early.** From David's answer to who may pull a sitting forward: where the series allows it, the child does it themselves, wherever they were looking when they finished the day's tasks.

  **Who may.** A kid could not, on the phone, the web or the server. Now a kid may bring forward and put back the next sitting of [their own series](../packages/data/src/policy/tables.ts), where a parent has turned on "Allow work-ahead", and may change nothing else about it. A parent may for anyone. With nobody logged in, whoever does it says who they are, as for checking off, and the history has their name.

  **Where, and how it is said.** One piece, on [the web](../components/sync/task-series/PullForward.tsx) and [the phone](../mobile/src/powersync/tasks/PullForward.js), with [the timing and the words](../packages/data/src/tasks/pull-forward.ts) shared. It is on the chore itself, in the web's lists of chores and of tasks and on the phone's Chores tab; on My Task Series and the phone's Tasks tab; and on the phone's pages for a series and for a task, where the last task is marked done. It shows only once it can be used: "That's everything for today", with the button "Do tomorrow's tasks today" or "Do Thursday's tasks today". Then it says that those tasks are part of today now, with "Put them back" until someone begins them. That replaces an undo that was gone after ten seconds, or when the page was left. A parent is still told beforehand, on a series and not on a chore, when it will be possible.

  **Checked.** The timing, the words and the rules in unit tests, each person's right to do it against a real Postgres, and both apps' screens in component tests. A child does it from the chore and puts it back in Chromium, Firefox and WebKit, against the real sync service.

  **Known.** On a day its chore is not due, a series has no chore to show on the web, so there is nowhere there to do its tasks early. The phone's Tasks tab lists them on any day.

- **2026-12-27 — Phase 7, the 32nd of a Nepali month, and the committee's own calendar.** From David's rules for what a corrected calendar does to an event at the end of a month, and the sources he named. How it now works is in [Nepali dates that stay right](#nepali-dates-that-stay-right).

  **An event on the 32nd is on the 1st of the next month in a month with 31 days.** It was on the 31st. It still means the 32nd, and is back on it in a year that has one. Changing it on such a 1st changes the date it means, not the one it landed on.

  **An event can keep to the last day of a month**, however many days that has. The form offers it as a third choice when the day picked is the last of its month, and the line of plain words reads "last day of Asar", "last day of every Nepali month" and "the 1st of every Nepali month". It is stored as `2084-03-last` ([migration 0033](../db/migrations/0033_nepali_last_day.sql)).

  **An event that ends up in another month is pointed out to parents.** It comes first in the notice, marked, with the reason: "Jeth 2084 has only 31 days, so this is now on Asar 1." It is listed even when its Gregorian day is the same, which is what happens when a 32nd turns out not to exist. An event that keeps to a Gregorian date and only happened to be on a 32nd stays on its day, and is among those that "stay where they are".

  **Who publishes the official calendar.** The Nepal Panchanga Nirnayak Bikas Samiti, at npns.gov.np, as a printed calendar in a PDF. No calendar of theirs for 2084 turned up in a search on December 27. Of the sources David named, [sambat](https://github.com/rjach/sambat) is read as the committee's voice: its table marks the years somebody has checked against that PDF, which are 2082 and 2083 so far, and leaves out years that are not published. It is one person's project from October 2026, so its word is taken only when one of the three sites has the same. [S4NKALP/nepali-calendar-api](https://github.com/S4NKALP/nepali-calendar-api) takes its dates from nepalicalendar.rat32.com, which the server already reads. meromiti.com and nepaliastrologer.com answer only with an account, and are not used.

  **Checked.** The arithmetic, the changing of such events and the correcting of them in unit tests and against a real Postgres, the form and the notice on the phone in component tests with React Native stood in for, and the notice in Chromium, Firefox and WebKit. The table of sambat was read by hand once; the server's reading of it is tested against a made-up table of the same shape.

- **2026-12-27 — Phase 7, Nepali dates that stay right.** From David's answer to what should happen when a year's calendar turns out other than the app expected: correct it as soon as it is known, tell every parent until one of them confirms, and show what changed. How it works is in [Nepali dates that stay right](#nepali-dates-that-stay-right).

  **The months' lengths are in the database.** The app came with a table of them, and a wrong month could only be put right with a new version of the app. [The table](../db/migrations/0032_nepali_dates.sql) now syncs to every device, and the server corrects it from three published calendars. The web's new screens and the phone ask [one calendar](../packages/data/src/calendar/nepali.ts) for every Nepali date. The views that the old web calendar shares with the new one ask it too, and in the old app it gives the dates it always gave.

  **An event can keep to a Nepali date**, once, every month or every year. It is chosen by picking the day in the Nepali calendar, or by writing one in the line of plain words, and can be changed on the form under "Keeps to". Such an event moves when the calendar is corrected. All others stay on their day.

  **Parents are told** by a bar over every page, on [the phone](../mobile/src/powersync/NepaliDates.js) and [the web](../components/sync/NepaliDates.tsx). It opens the events that moved, from which day to which, the events that stayed and have another Nepali date now, and the months that begin on another day. It cannot be dismissed, only confirmed, and one parent's confirming takes it away for all. The calendar's settings keep the last one to look back at.

  **What the calendars said on December 27.** For 2084, which begins on April 14, 2027, two of the three agree with each other and not with the app: Asar begins on June 15 and not June 16, and the months from Bhadau to Magh also begin a day sooner. Those two also differ from the app for 2085. The third agrees with the app. So the first check changes both years. All of this is what those sites expect. The committee's own calendar for 2084 is not out, and if it differs the app is corrected again.

  **Checked.** The arithmetic, the reading of each site's pages and the correcting of events in unit tests and against a real Postgres; the three sites themselves once, by hand. The phone's form, notice and settings are in component tests with React Native stood in for. Choosing a Nepali date and the notice on two devices at once pass in Chromium, Firefox and WebKit against the real sync service.

  **Two older faults these tests found**, both put right on the web. An event on the first of a month was drawn under the month's name, so that its title could be neither read nor clicked. And in the moment after an event was changed, the Delete key did nothing to it: the calendar already drew the change but looked for the event in what it had last read back.

  **Known.** An event brought in from Apple calendar keeps to its Gregorian date, since Apple sends no other. An event keeps its length when it moves, so only its first day is tied.

  **On staging.** Staging went from `f029198` to `9b61dbf` of the branch `staging-calendar`, which still leaves out the readiness build and its migration 0030. The new version first ran against a copy of staging's database, where its check read the three sites from feynman and corrected 2084 and 2085. The app was down for 10 seconds, with the same row counts before and after. Syncing stood still for about 25 seconds more, since the update had left the new sync configuration unreadable to the sync service. The check then made the same correction on staging itself: 15 months in 2084 and 2085 begin on another day, and none of the 250 events moved, because none keeps to a Nepali date yet. So the parents' notice is waiting there for one of them to confirm. The phone's build, `FamilySync-calendar-4.app`, went onto David's iPhone the same afternoon.

- **2026-12-27 — Phase 7, one set of rules for events, and events in plain words.** From David's second look at the phone's Calendar, and his yes to moving the website to the phone's rules.

  **Repeating events are changed by one set of rules.** The website's calendar and its event form had their own, in three places, with [the four faults](../roadmap.md) that splitting and moving a repeating event had there. They are gone, and both apps now [describe a change](../packages/data/src/calendar/edits.ts) and leave [the rules](../packages/data/src/calendar/series.ts) to work out the rows. The website [asks which dates](../components/sync/calendar/useDateScope.tsx) with the phone's three choices, where it had offered two. New in the rules: how an event repeats can be changed, started and stopped, for all of its dates or from one on; and an event keeps its time of day when its time zone is changed. An end picked for a repeating event is written as that day, and no longer as its last second in UTC.

  **Events in plain words.** [The reader](../packages/data/src/calendar/typed.ts) finds the days, times, repeats, people and tags in a line such as "swim practice for Eli every other Friday 4-5:30", in either calendar's months, and leaves the rest as the title. It runs on the device, with no service and no language model. A new event's form has the field at the top on the phone and the web, and fills in what is below as someone types. What it read is shown in small labels, and pressing one makes it plain words again. What is changed by hand stays until the words say something else of that part.

  **The phone's event form is rebuilt** on [a sheet](../mobile/src/powersync/calendar/ModalSheet.js) that goes down to the bottom of the screen, with the keyboard over it, so there is no gap between them. Its handle pulls it down to leave. [Days and times are picked](../mobile/src/powersync/calendar/WhenFields.js) and not typed in a format. It can now say how an event repeats and until when. A later start takes the end along, on the web too. Leaving a form with something in it asks first.

  **On its side, and to any date.** The month is beside its day's events, and the day view has the number of days that the settings name for each way up. The names at the top open a picker in their own calendar. The months' colors fade into each other and are less than half as strong. The agenda goes on for as long as there is anything to come; its three years were copied from the old screen.

  **Pull Forward** was only to be seen once a day's tasks were done, and nothing said so. A parent is now told on the series, on the phone and the web.

  **Checked.** The rules against a real Postgres, the reader on its own cases, and the phone's Calendar in component tests with React Native stood in for. The website's changing, dragging, deleting and typing of events pass in Chromium, Firefox and WebKit against the real sync service. The reader gives the same answers in the phone's JavaScript engine, on the Mac, in a fraction of a millisecond. Nobody has seen any of it on a phone.

  **On staging.** The server runs `f029198` of the branch `staging-calendar` since December 27, 9:16 AM. The phone's build is signed and was not installed that morning, with the iPhone out of the Mac's reach. It is a new bundle in the same native app, which is now also allowed to turn.

  **Known.** The reader takes "January 5, 6 and 7" as the first of those days, and "every morning and evening" as once a day. An event can still not be tied to a Bikram Samvat date, and the lengths of the Bikram Samvat months after 2083 are the converter's estimates. Two other tables, which agree with each other, start seven months of 2084 a day earlier. What to do about both is David's to decide.

- **2026-12-26 — Phase 8, the readiness build.** What [the cutover protocol](#the-cutover-protocol) asks of every copy of the app is built, on InstantDB and on PowerSync, on the web and on the phone. None of it is live. The live server needs Postgres first, for this alone.

  **Each device has a token of its own.** Until now every browser held the same cookie, so no device could be told from another or turned away by itself. A device is now given its own when it is activated, and one from before is given one the first time it checks in, with nothing for anybody to do. Only a token's hash is stored. What every device used to share goes on working for 90 days after migration 0030, or until a parent ends it in Settings. A deployment without Postgres works as before.

  **Checking in.** A device reports its build, its backend, who is logged in, and how many changes it has not sent and since when: as it opens, when it comes back to the front, and every minute on screen. Every answer from the server's routes also says what the installation says, so a page that is asking for anything else hears of a change at once. The phone hears within the minute.

  **Settings has a list of devices** for parents, in the old app and the new: what each is, when it was last seen, whether it is up to date, and what it has not sent. A device can be named or removed.

  **Pausing.** [One script](../scripts/powersync/installation.mjs) pauses changes, lets one person make them, resumes them, sets the backend, requires a build and starts a new generation. The server refuses every change while they are paused. So does the app itself, with a bar that says why. The plan had this as one check in the data layer. The old screens hand InstantDB a transaction from about fifty places, so there the check is on InstantDB's own client, which all of them go through.

  **Starting again.** When the backend or the generation changes, or a build is required, a page discards what it kept for starting offline and reloads. It does so once for each reason and never under someone who is typing; after that there is a button. The phone starts itself again on the server's new answer. It cannot install a new build, so it says that it needs one.

  **The journal.** Each change made on InstantDB is written down on the device until InstantDB confirms it: who made it, when, and what it was in the words of the family's history, never a PIN. What was refused after the screen had said it was kept is shown so that it can be made again. So is whatever was still waiting when the family moves, on the app on PowerSync. It hooks into the insides of InstantDB's client, whose version is pinned, and [a test](../test/contracts/instant-journal.contract.dom.test.ts) runs it on the real client.

  **Checked.** The unit, integration and component suites, with the server's part on a real Postgres in process. In Chromium, Firefox and WebKit, against the real sync service: a device that joins the list, is named and is shut out; changes paused and resumed; the data replaced while a device holds an unsent change; and a required build. The old app's production build ran in Chromium with Postgres beside it and InstantDB out of reach: it made its tables, a browser was activated and checked in, changes were paused and resumed, and the browser was removed and shut out. The phone's app bundles, and its part is tested with React Native stood in for.

  **Not seen or tried.** Nobody has looked at the Settings list, the bars or the phone's part on a real device. The journal has run on InstantDB's client with no connection, and not against InstantDB itself. That is for the rehearsal.

  **Limits.** InstantDB does not know the household's devices, so until the move a removed device is stopped by the app, which shuts it out and ends its login, and not by InstantDB. Removing a device does not erase the copy of the family's data it already holds. Until the shared cookie ends, someone who deletes a removed browser's own cookies one by one could come back in with it. A device activated after this version needs activating again if the app goes back to an older one, or if the list of devices is lost.
- **2026-12-26 — Phase 7, the phone's Calendar after David's first look.** He tried the round below on the iPhone and said that overall it works well. These are his changes to it.

  **The month is two calendars at once.** Neither is the main one, so the weeks run on with [no break or label between months](../mobile/src/powersync/calendar/MonthView.js). The month being looked at in each calendar is named at the top, in a color its days have too: one color for the Gregorian month, one for the Bikram Samvat month, and a third where they overlap. The month being looked at is the one with the most days in sight, found for each calendar by itself. Both dates on a day are the same size.

  **Without end.** [The weeks](../mobile/src/powersync/calendar/Weeks.js) go from 1900 to 2200, in place of two years back and three ahead. The converter knows Bikram Samvat from 1943 to April 13, 2034. Later days have only their Gregorian date, and the month view says so. Before 1943 it gives wrong dates without saying so, and the phone no longer shows those.

  **Filters and settings leave the calendar in use.** [Both sheets](../mobile/src/powersync/calendar/PullSheet.js) are over the calendar and not in place of it. Their handle is pulled up for more, down for less, and to the bottom to put them away.

  **A login comes back to where someone was.** It mounts the app afresh, and the phone's pages have no address to go back to, so it always landed on Today. [The place is now kept](../mobile/src/powersync/StayPut.js) through a login for every page. The Calendar also keeps its day, its scrolling and its search, and goes on to the new event if one was asked for. Logging out still starts from Today.

  **Events.** The form has whom an event is for, with everyone when nobody is chosen, as on the web. While an event is dragged, the days or the time it would land on are marked, and what is carried says when that is.

  **Checked.** Component tests with React Native stood in for, and the login against React Navigation's own code. That found one fault before it reached a phone: the second login in a row would have crashed the app. Laying out the weeks was timed on the phone's JavaScript engine, on the Mac. Nobody has seen any of it on a device.

  **On the iPhone.** The build is installed on David's iPhone since 4:25 PM that day, from the branch `staging-calendar`. Only the phone's code changed, so staging's server is still `5b5478a`.

  **Not built.** Views for a phone on its side, and typing an event in plain words. David asked to hear how each would work first.
- **2026-12-26 — Phase 7, the phone's Calendar, and pulling a sitting forward put right.** David asked for the two together and looks at both later.

  **Pull Forward.** The count of sittings pulled forward was never put back, so the day after one was done the next was passed over. It now goes with the day it was for ([migration 0031](../db/migrations/0031_pulled_forward_on.sql)) and means nothing on another. What is left of a series is laid over its chore's days in [one place](../packages/data/src/tasks/schedule.ts), and the next sitting, the projected end, how far ahead or behind it is and the editor's dates are all read from that. So the next sitting is no longer given as too far off once one is done, and the last can be pulled forward. The dashboards, Today and a chore's details show a sitting pulled forward to today. On the web's My Task Series only a parent is offered it.

  **A series that kept to its plan was called late.** The same sums were behind it: with a sitting done each day as planned, it read as one day behind on the second day and two on the third. That was not on the list and came out of the tests. The live app still has this and the faults above. One is left: when a sitting is all handed in for review the next one shows, and if a parent approves it that same day the view goes back to the one approved.

  **The Calendar.** [The tab](../mobile/src/powersync/calendar/Calendar.js) is the old one, with its month, day and agenda views, filters, settings, dragging and event form, over the local database.

  **Repeating events.** They show on every one of their dates. Changing, moving or removing one asks whether that is for this date, this and the ones after it, or all. The old phone form never asked, and drew a repeating event on its first date only. The rules are in the [data layer](../packages/data/src/calendar/series.ts). The website's calendar has rules of its own with four faults: a series that is split keeps its whole count in both halves, dates are moved without regard to clock changes, a date moved by itself loses its tags, and later changed dates stay with the wrong half. It could be drawn from the shared ones.

  **Different from the old Calendar.** Filters and the choice of Gregorian or Bikram Samvat dates were set but never applied. The month's name did not follow the scrolling. In the day view the names were out of line with their columns, 7 and 14 days ran off the screen, and tapping an event opened the form for a new one. A dragged event landed by where the screen had been before it was scrolled. A new event at a time was saved as free time. When a parent logs in to add an event, the form then opens on the day that was chosen.

  **The old one probably does not open.** Its settings make the phone's key-value store in a way that the installed version of that library does not offer. That is read from the code and has not been run.

  **Checked.** Component tests draw [the Calendar](../test/dom/mobile/calendar.dom.test.tsx) over a real local database, with React Native, the list and the dragging finger stood in for; the rules for repeating events run [against a real Postgres](../test/integration/data/calendar-series.node.test.ts). The unit, integration, contract and component suites pass. For Pull Forward the task series, dashboard and chore day specs pass in Chromium, Firefox and WebKit. On the family's 248 events a month takes at most 10 ms to work out, on the Mac. Nobody has seen the Calendar on a phone or an iPad. Its scrolling, its sheets and how a drag feels are untested.

  **On staging.** Staging went from `c547634` to `5b5478a`, the branch `staging-calendar`: these changes and still not the readiness build, which waits for David's word. So migration 0031 is there and 0030 is not; the two do not touch each other, and 0030 is applied when it arrives. A dump first, healthy again in 10 seconds, the same number of chores, completions, messages, tasks, events and logins, and the sync service took its new rules. Its checkout is on that commit, on no branch, because the sync service reads its rules from there. The same version is installed on David's iPhone.

- **2026-12-26 — Phase 7, the phone's Tasks tab and countdown, and every date of a repeating event.** David looked at the round below on staging and the iPhone and said that everything looks good.

  **Repeating events.** Today on the phone and the web's dashboards listed a repeating event only on the date it is stored under. [The data layer](../packages/data/src/calendar/occurrences.ts) now works out an event's dates, and the calendar page, which had two copies of this arithmetic, uses the same one. That fixed three faults in the calendar: an event kept in another time zone moved an hour when that zone's clocks changed and showed dates that had been skipped; a weekly event early in the morning could land a day late; and west of UTC a repeating all-day event was drawn a day early. The live app still has all three. Compared on staging's 58 repeating events and 688 dates, old and new differ on 3 dates in Kathmandu and 14 in Chicago, and in each the old one was wrong.

  **Tasks.** [The tab](../mobile/src/powersync/tasks/Tasks.js) and the three pages it leads to, a series, a task and their history, are the old ones with their reads and writes on the data layer. The count of new feedback on Today now opens the series. On a phone, titles and descriptions have the card's width.

  **Different from the old Tasks pages.** A new response no longer takes the earlier one out of its own update, and a parent's feedback no longer takes the kid's. What is being written survives a change arriving from another device, and on a shared device belongs to whoever wrote it. A task that needs a response cannot be marked done from the list without one. An empty grade is not saved as 0. A file that cannot be sent says so. The history is in words and not raw data. A past day is a parent's to change. Pull Forward and its undo are shown to parents only, because the server has always refused them from kids. With nobody logged in, a task asks who is doing it. The Refresh button is gone, since the page is live.

  **The countdown.** [The phone's](../mobile/src/powersync/Countdown.js) is the old screen. What moves a run on, times it out and ends it was the same 300 lines in the old phone app and on the web, so it is now [one hook](../packages/data/src/chores/countdowns.ts) in the data layer that both screens are drawn from. The screen gives it a clock, asks who is there, and says what went wrong.

  **Different from the old countdown.** With nobody logged in the buttons are there and ask who it is, as on the web. While the family's server has paused changes the phone's countdown says so, and moves nothing on by itself. "Are you still there?" is drawn over the page and not in a sheet of its own, because iOS shows one sheet at a time and answering can open the one that asks who is here. On both, a step just started no longer reads as "Nice work!" for its first moment.

  **Tasks went by the device's day.** A family's day ends at three in the morning unless a parent says otherwise. Which tasks show on a day was worked out from the device's calendar, and a series' planned and projected ends from the UTC date. So after midnight, and on a device in another time zone, today's tasks were missing from the Chores page, the dashboards, My Task Series and the phone. A browser test that ran at half past one in the morning found it. The arithmetic now has to be told the family's today. The live app still has the fault.

  **The arithmetic of pulling forward is wrong, and is left as it was.** The live app, the web and the phone share it. Once a sitting is done, the next one is given as further off than it is, and the projected end does not come closer. The last sitting cannot be pulled forward. The count of sittings pulled is never put back, so the day after one was pulled and finished, a sitting is skipped. Measured on made-up series, not on the family's. It is on the [roadmap](../roadmap.md#77-the-app-built-new-on-powersync).

  **Checked.** Component tests draw [Tasks](../test/dom/mobile/tasks.dom.test.tsx) and the [countdown](../test/dom/mobile/countdown.dom.test.tsx) over a real local database, with React Native stood in for. The specs for the calendar and the dashboards, the countdown, checking off, routines, task series and the chore day pass in Chromium, Firefox and WebKit, and so does the unit suite. Neither Tasks nor the countdown has been seen on a phone or an iPad yet, and sending a file from the phone has not been tried against a server.

  **Not carried.** Discussion leads to Messages, and Edit and Review Queue to More, which have not moved yet and say so.

  **On staging.** Staging went from `665a72d` to these changes alone: the image was built from a branch that starts at `a3ab7ea` and leaves out the readiness build, which is on `main` and not finished. Its checkout is at `a3ab7ea`. No migration, no change to the sync rules, and a dump of its database first. It was healthy again in 8 seconds, with the same number of chores, completions, messages, tasks and logins. The same version is installed on David's iPhone.

- **2026-12-25 — Phase 7, the phone's Today tab, and declined changes on the web.** The phone opens on [Today](../mobile/src/powersync/Today.js), the old tab copied with its reads and writes on the data layer. Checking off, the pickers for a person and a day, and whose day is shown are now shared by Today and Chores.

  **On a phone it is one column.** The old tab puts four cards on one screen, two by two, and on a phone that leaves each about half its width. Where the screen is narrower than 720 points the cards are now full width, one under another. A wider screen keeps the grid, with room at its sides. The sums that size its cards were rewritten; on 200,000 made-up days they agree with the old tab's.

  **Different from the old tab.** A chore someone else has claimed is not counted as left, as Chores already had it. A finished task series is no longer listed for good as "No scheduled tasks", though new feedback in it still counts. Days pulled forward are respected. An all-day event goes after its last day and not a day later, and an event removed from Apple Calendar is left out. With nobody logged in, messages are not on the device, so the card asks for a login.

  **Not carried.** Repeating events show only the date they are stored under, on Today as in the old app and on the web's dashboards. The count of new feedback leads to Tasks, until a series has its own page on the phone. Both were done the next day, in the entry above.

  **The web tells a declined change on its chore too.** The message is on the chore's row, in a routine's row for a step folded into it, and under one person where the list is grouped. Until that row has been on the screen, and on every other page, the message is above the page, names the chore and its day, and leads there. A "Done" fold that hides the chore is opened for it. [Its words](../packages/data/src/sync/words.ts) are the same on the web and the phone, and say whose change it was: the phone told a parent that a child's declined checkoff was "yours".

  **A phone keeps its activation when an answer is lost.** The server canceled the old device token before it answered a request for a new one, so a dropped connection at that moment lost both. It now cancels the old one when the new one is first used.

  **Checked.** Component tests draw Today over a real local database. A [browser spec](../e2e-sync/declined.spec.ts) has two people claim one chore, one of them offline, in Chromium, Firefox and WebKit. Nothing here has been seen on a phone or an iPad yet.

  **On staging.** Staging went from `dc10ff7` to `665a72d`: a new image, with no migration and no change to the sync rules, after a dump of its database. It was healthy again in 10 seconds, with the same number of chores, completions, messages and logins. There a token's answer was thrown away on purpose: the old token still got a new one, and stopped working once that was used. The same version is installed on David's iPhone.

- **2026-12-25 — Phase 7, the phone's tab bar and Chores tab.** The iOS app on a PowerSync deployment now opens the old app's tab bar instead of the slice's single screen. [Chores](../mobile/src/powersync/Chores.js) is the old tab copied whole, with its reads and writes on the data layer. The other tabs and the countdown are there under their own names, and say that they have not moved yet. The slice's chore day, `ChoreDay.js`, is gone, and with it the view of everyone's chores at once, which the old phone app never had.

  **Two apps in one build.** The pages are under `mobile/app/sync/`, as on the web. The [root layout](../mobile/app/_layout.js) gives a device one app's pages and leaves the other's out, by a [list](../mobile/src/powersync/old-routes.js) that a contract test holds to the files there are. [PowerSyncHome](../mobile/src/powersync/PowerSyncHome.js) goes around the new pages and says who is on the device.

  **Behavior carried from the web.** With nobody logged in, the names are above the list, and marking a chore asks who is doing it. A kid cannot change a past day. A chore for a day to come asks first and names the allowance period. A day already paid says so, and a chore called off is shown, with a way for a parent to put it back. The day and the person on the screen stay when a name is picked.

  **A declined change is told on its chore.** It was first pinned above the list, where David could not tell what it was about. The chore's card now says that the checkoff was declined, who claimed it first and when, with Dismiss beside it. While that card is scrolled away, on another day or in another list, a button at the bottom names the chore and leads to it. A change whose chore this device cannot name is still told above the list.

  **Different from the old tab.** "Now • Now" on a section is "Now". "Completed today" and "recorded today" no longer say today on another day. A finished chore is not listed as late. The list of people scrolls. Log Out in the profile menu logs the person out and leaves the device activated; the server is changed from Household, with nobody logged in.

  **Seen on David's iPhone, and fixed.** The first build had no icons: the bundle looks for its fonts in an `assets` folder beside `main.jsbundle`, which a build with bundling skipped does not have. The old tab's header, copied whole, does not fit a phone in one row, so there it takes two. A chore's title, tags and description each have the card's width, and the tab names are small enough to fit.

  **Checked.** [Component tests](../test/dom/mobile/chores.dom.test.tsx) draw the tab and the tab bar over a real local database, with React Native stood in for. The unit suite, lint and both typechecks pass, and the iOS bundle builds. The iPad's layout has not been looked at.

  **The rest of the phone checks, on this build.** David ran them on the iPhone against staging, and staging's records agree with each. The morning's declined claim was told on its card and Dismiss reached the server. With the app in the background for half a minute, a chore was marked done on the web under another name; the phone reconnected when it was reopened and had the change within a second. A child logged in with Remember me, a parent logged in without it and logged out, and the phone went back to the child by itself. A long sleep, hours or overnight, was not tried.

  **A phone can lose its activation.** Back on the family's network after hours away, the iPhone asked for the device key again. The app trades its device token for a new one each time it opens or resumes, and the server cancels the old token before it answers. If the answer never arrives, the phone is left with a canceled token and drops its activation. That is what the code allows and the likeliest cause here; the reason the server gave was not seen. Fixed the same day, in the entry above.

  **Not carried.** Choosing who covers a job nobody has, and calling a chore off, are still only on the web.

- **2026-12-25 — Staging moved to the December fixes.** Staging went from `122861c` to `dc10ff7`, with migrations 0026–0029.

  **Upgrade.** Backed up both databases and the files. Restored the copy to a separate database on feynman, ran the four migrations there with the new image, and compared a digest of every table before and after. Only `message_threads` was rewritten, in its 14 rows; `pin_tries`, `finance_requests` and `activation_tries` were added empty. Then paused the app and the sync service, took final dumps, fast-forwarded the checkout and started the image already built. Staging was down for 11 seconds. The same comparison on staging gave the same result, and the installation stayed on generation 1.

  **Verification.** A child with no PIN logged in through the new version. The list of files was refused to that login and to the shared kid's, from the phone's route and from the Files page. On the copy, a parent's login was given the list by both, and the third wrong PIN in a row started the wait. The child's login downloaded a complete copy through the staging address: 41 tables and 4,637 rows, with the family, chores, versions and completions all matching the database and none of the server's own tables among them. Two attachments opened through their signed links. The test logins were ended. These were Node clients; no browser or phone had opened the new version when this was written.

  **What was left.** The two `/media/` headers in the [staging guide](powersync-staging.md) are not in feynman's Caddy yet, so attachments arrive without them. A request for the list of files with no login at all is refused with a server error, not a request to log in, because staging has no InstantDB to ask who it is; no screen makes that request, and the question goes away with InstantDB.

- **2026-12-25 — Phase 2, staging caught up with the iPhone.** Family Sync activated on David's iPhone and downloaded the family, settings and units. The day list was empty. Staging ran `ae22c35` with migrations through 0014. The phone reads schedules from `chore_versions`, introduced in 0021. A test client using the phone's data layer reproduced the problem over HTTPS. It received 41 chores and no versions, so the day list had nothing to show.

  **Upgrade.** Restored the staging backup to a separate database on feynman and rehearsed 0015–0025 there. Paused the staging app and sync service, took final dumps of both databases, fast-forwarded staging to `122861c`, applied the migrations and started the new app and sync rules. The installation stayed on generation 1. All 41 chores gained a first version. The 123 assignments kept their rotation order. All 315 completions and 40 ledger entries matched the backup. Migration 0019 rounded three balances by at most 0.002. All ten matched at their displayed precision.

  **Verification.** The same local SQLite copy caught up over HTTP streaming without being reset. A fresh WebSocket client agreed. Both received 41 versions and computed 94 assignments across nine people on December 25. These were Node clients through the staging proxy.

  **Physical iPhone, online.** David confirmed that Family Sync showed the chore list after the upgrade. He checked off one of his own chores and the badge returned to Synced. Staging accepted one completion under the parent session for the correct person and day, with no refusal. A separate Chromium session opened the same chore and showed it as done. The undo, made on the phone, was accepted once, and the open browser changed the chore back to pending without a refresh.

  **Physical iPhone, switching people.** David switched from a parent's login to a child who has no PIN, without Remember me. Staging opened a session for the child and ended the parent's. The phone showed the child's name, and on the day before it said that only a parent can change past days. The child then checked off a sibling's chore. The phone named the child as the recorder, and staging stored one completion for the sibling with the child as recorder.

  **Physical iPhone, offline.** Signed in as the same child, David turned on airplane mode and checked off two daily chores and an up-for-grabs one. The badge counted three changes waiting, and still did after the app was force-closed and reopened offline. Meanwhile a sibling claimed the up-for-grabs chore in Firefox on a Mac. When the phone reconnected, staging received the three changes in the same second, each once. It accepted the two daily chores and refused the claim, and the phone's row changed to the sibling's name.

  **The explanation was not seen.** The phone did not appear to say that its claim had been declined. The sync service's log shows the refusal reaching the phone's connection within a fifth of a second. The chore day (`ChoreDay.js`, since replaced) drew refusals and errors at the top of the scrolling list, out of sight of anyone scrolled down to the chore. David scrolled up and found the message there. Refusals and errors are now pinned above the list. The change passed lint and the typecheck, and a signed build with it is ready. It has not been run on a device. The web app's notices are inside the page's scrolling area too. Whether they can be scrolled out of sight there has not been checked.

  **What remains.** The [device checklist](../mobile/README.md#on-iphone-and-ipad) still calls for a remembered child's view returning after a parent signs out. Backgrounding and resuming is also untested, and so is the pinned message. All three were run later the same day, on the build with the Chores tab (above).

- **2026-12-22 — Phase 2, the chore day in the iOS app.** The [Expo app](../mobile/app/_layout.js) now opens a native chore day (`ChoreDay.js`, since replaced) on a PowerSync deployment. It uses the same session manager, schedule, completion writes and refusal stream as the web app. The household menu reads the roster, family day settings, currencies and units. Choosing a name to check off chores uses the shared session. Signing in uses the member's own database and the family's Remember me rule.

  **Two failures on the simulators changed the implementation.** The first household request could carry the old bearer token just as the server revoked it on refresh. Requests now wait for rotation, while local reads can start immediately. The browser's forced WebSocket transport stalled after an offline restart when the app server came back before the sync service. With the native SDK's default HTTP stream through Expo, both devices recovered those same queued writes when the service returned.

  **Checked on an iPhone 17 and an iPad (A16) simulator on 26.5.** The full app ran with an embedded bundle and a fictional household on a local Next.js build, Postgres and PowerSync. Fresh activation reached the chore day on both. A name-only checkoff and its undo crossed devices. Sign-in worked with and without a PIN, and signing a parent out returned to a remembered child. With both services stopped, both children claimed Laundry and one recorded Dishes for the other. After quitting and reopening, one device still had one change waiting and the other had two. Postgres had no completed jobs yet. Once connected, both devices caught up. Postgres held one claim and the assisted completion with the right recorder. The second claimant saw and dismissed the refusal.

  **Physical check pending.** The development copy installed on David's iPhone 15 Pro is named Family Sync. It uses a separate bundle ID and URL scheme. Its development profile omits push notifications. The [device checks](../mobile/README.md#on-iphone-and-ipad) still need a run against staging. The simulator tests stopped the services on the Mac. They do not establish what happens when iOS suspends the app or the radio is off.

- **2026-12-22 — S2, the native SDK on Expo 54.** The iPhone 17 and iPad (A16) simulators, both on 26.5, ran the app's iOS target with a separate bundle ID and an embedded test screen. The code and the steps to repeat it are on `codex/powersync-ios-spike` at `7f4dda2`, in `mobile/spike/README.md`. The shipping app still uses Instant.

  **What worked.** Expo 54.0.33 and React Native 0.81.5 ran Hermes and Fabric with `@powersync/react-native` 2.3.1 and `@op-engineering/op-sqlite` 18.2.5. SQLite reported 3.53.4 and the PowerSync extension 0.5.3. The SDK matched the repository's `@powersync/common` version. Xcode 26.6 rejected the constant format strings in React Native's `fmt` 11.0.2 under C++20. Compiling just that pod as C++17 fixed the build. The mobile typecheck needed the root path alias and strict null checks for the shared data layer.

  **What the test proved.** Two children in a test household signed in with the shared session manager, one with a PIN. A loopback server ran the app's session, sync token and upload handlers with mobile bearer tokens. Each simulator downloaded two chores over WebSocket from the local PowerSync service, disconnected and marked Dishes done through the shared chore mutation. The test terminated both apps. Before allowing any server request on relaunch, it checked each child's identity, chore day, checkoff, database client ID and pending upload ID. Postgres still had no completions. After reconnecting, both devices showed both checkoffs, both queues emptied and Postgres held exactly the two original uploads, two completions and zero refusals. The iOS simulator build, root and mobile typechecks and spike lint passed.

  **What remains.** The spike supplied test device tokens and configuration. It held back sync and blocked API calls in the app to simulate disconnection. [Phase 2](#phase-2--one-slice-end-to-end) still needs the app's own activation, secure session storage and screens in a development build. Try airplane mode, backgrounding and resuming on physical hardware. The oldest supported iOS version and the separate Safari and home-screen checks remain untested.

- **2026-10-19 — The old frame's sign-in, badge and activation; the retired dashboards kept; Local media; the Dark theme's calendar controls.**
  An audit of every component the old pages and frame draw against the new app found the frame's own pieces, built before the rule that a new screen is the old one, still the new app's: a person switcher instead of the old sign-in dialog and avatar menu, a parent gate without its Open Login, a different sync badge, no debug time widget, and `/activate`, which on a PowerSync deployment was still the old page in the old frame and so loaded InstantDB. All are now the old components on the session manager. "Remember me on this browser" keeps its meaning: anyone who did not check it is signed out after an hour untouched. The waiting-changes count the new badge showed is in the old badge's tooltip. A device with nobody signed in still shows the family's day (David, 19 October). The two dashboards Home stopped drawing in March — the family overview, and the personal widget grid with its header and nine widgets — are kept at `/preview-retired-dashboards` with their reads on the data layer, which gained `useChoreCompletionsBetween` for a run of days; the Settings panel reads the real widget registry again. `/childwidget` is deleted. The file manager's heading says Local media. In the Dark theme the calendar's outline buttons and the popovers that open inside the header were light text on white; controls marked `themed-controls` now take dark colours from the theme's palette.
  **Measured:** the range read (1 case) and the activation rewrite (middleware cases); in Chromium, Firefox and WebKit, the whole browser suite signing in through the dialog: 81 passed, two skipped, one WebKit failure (the second browser of the messages test signing in slower than 15 seconds) which passed twice when given 30; a new device let in from `/activate` in Chromium and Firefox; the retired dashboards page in all three; the Dark theme's calendar header and its three popovers looked at in screenshots in Chromium. **Measured on the test machine:** Playwright's WebKit is refused the private file system, so the app's database there runs on IndexedDB; Chromium and Firefox both open it. **Not known:** whether Safari on the iPad is given it.

- **2026-10-19 — The dashboards, as the old ones; every web page has moved.**
  Home is the old dashboard page over the data layer: each person's own view, and the family's freeform dashboard with its nine widgets, its edit mode, catalog, widget settings and themes. The dashboards module reads the family layouts with their widgets and each person's arrangement, and writes them; setting up the first layouts and replacing a layout's widgets are one transaction each. The widgets read the chore board, the task series, the calendar, the threads, the envelopes, announcements, queues and rules, through the data layer's own schedule, timing and XP in place of the shared helpers that took Instant's shapes. The canvas, dragging, resizing and snapping are the old components used as they are.
  **What the work showed.** Three things were dead in the old code and are not carried: an overview of the family in the page's own file that nothing drew, and the personal widget grid and header that nothing used. The nine personal widgets the Settings panel lists were drawn nowhere either; the panel keeps their descriptions. The dashboard's first layouts, announcement expiry and the content queue were written as they were drawn from any device; they now are only from a parent's, which is all the write rules ever allowed, and any device leaves out an announcement whose time is up. Home's header buttons fold the navigation into one menu at a laptop's width, as before; two browser tests had assumed it would not.
  **Measured:** against a real Postgres, the family layouts and widgets, set up together, moved, replaced and removed, a kid refused, and a person's arrangement kept (4 cases); in Chromium, Firefox and WebKit, a parent's family view set up and drawn with the day's chores and the chat, a kid seeing it and turning to a person's view, and the Settings panel present. The full browser suite before the navigation fix: 71 passed, one skipped, six failed, all six the two Settings tests in each browser; with the fix those pass in all three. **Not tried:** edit mode, moving and resizing, the catalog, widget settings, the personal view's other days, or any widget beyond the chat and the chore matrix, in a browser.

- **2026-10-19 — History and files, as the old pages.**
  `/history` is the old page over `useHistory`, a page of the family's history from either end with each entry's actor, the people it touched, its files and the message it records; its task hand-ins and feedback come from the data layer's task series and are drawn with the new app's update thread. `/files` is the old file manager, handing its server actions the person's session instead of an Instant token. Home, the family dashboard, is now the only page not moved.
  **What the work showed.** The calendar's header controls, which sit in the frame on every page, read the family, every chore and every tag wherever they were; they now read only on the calendar. In WebKit, the two-browser messages test sometimes timed out while the second browser was still loading its database worker; it now waits longer for that, and passed three times in three alone. The cause is inferred from the trace, not proven.
  **Measured:** against a real Postgres, a page of history from either end with its people, files and message (1 case); in Chromium, Firefox and WebKit, an entry showing with who did it, and a parent uploading a file that is then listed. The full PowerSync browser suite ran once with the history and files tests: 70 passed and one skipped; the file test then failed in all three browsers on files left by earlier runs, and the messages test failed once in WebKit, both since fixed and rerun alone. **Not tried:** the history's filters, a task hand-in or feedback in the history, or deleting a file and the sweep of unreferenced uploads, in a browser.

- **2026-10-19 — The content page, as the old one.**
  `/content` is the old content queues, announcements and house rules with their reads and writes on the data layer: `useAnnouncements`, `useContentQueues` and `useFamilyRules`, each with its files, and a write for every change the page makes. How a queue moves on (`contentQueueAdvance`) is the data layer's: the old helper built Instant transactions, and is now a function that answers with the changes, applied in one transaction. A rule and its first version name each other under a check deferred to the end of the transaction; the device's one transaction reaches the server as one.
  **What the copying turned up.** The old forms only ever added files, so one taken off came back; the old rule editor put only new files on a new version, so writing a rule again lost its files; and "Skip to next" moved the queue on as if a whole queue length had passed. All three are fixed in the new page and left in the old. The old dashboard widgets also move the queue on and expire announcements as they are drawn, from any device; only a parent's device may now, which matters when the dashboards move.
  **Measured:** the queue's rule (4 cases); against a real Postgres, an announcement keeping only the files left on it, expiring and shown again, a queue shown, moved on, forced on and an item put back last, a rule written three times keeping its files, and a kid refused (4 cases); in Chromium, Firefox and WebKit, twice each, a parent making a queue and showing its item, posting an announcement, and writing a rule twice. **Not tried:** files in a browser, a queue that loops, archiving and requeueing from the page, and an announcement expiring on screen.

- **2026-10-19 — The calendar, as the old page.**
  `/calendar` is the old calendar, its event form and the header's calendar controls, with their reads and writes on the data layer; the views, the detail dialog, drag and drop and the recurrence dialog are the old components used as they are. Underneath: `useCalendar`, every event with whom it is for and its tags in the calendar's own terms (an all-day event's days and a timed event's instants as one start and end), and `changeCalendar`, a list of changes made in one transaction with the history entry that records them. A change to a repeating event is several rows at once — the series, the occurrence split from it, whom each is for — so the calendar's recurrence logic stays in the component, as it was, and each write it built becomes one call.
  **What the work showed.** Instant kept the repeat rule twice, as attributes and as iCalendar lines; the schema keeps the rule and its dates alone, so the calendar's writes of the lines are gone. The old query asked only for events starting within a month of what was on screen, which a device has no need to do; it reads the whole calendar, a few hundred rows. `useCurrentMember` started a read in each component that asked, so the event form, opened and saved quickly in WebKit, did not yet know who was writing and recorded no history; the frame now reads the person once for every screen, and the calendar takes who is signed in from the session. The browser tests found it; it passed in Chromium and Firefox.
  **Measured:** against a real Postgres, an all-day event with people and a new tag and its history, a change that names only what changes, a repeating event with a changed occurrence removed together, and a kid refused (4 cases); in Chromium, Firefox and WebKit, three times each, a parent adding, renaming and deleting an event with the history holding all three, and a kid seeing an event on its day. The whole PowerSync browser suite passes (65, one skipped). **Not tried:** dragging an event, any change to a repeating event, tags and people from the form, the year, day and agenda views, search and filters, or an event brought in from Apple calendar, in a browser.

- **2026-10-19 — Messages, as the old page, with presence and notifications.**
  `/messages` is the old page with its reads and writes on the data layer: `useMessageThreads` reads every thread the device holds with who is in it and the signed-in person's place in it, and `useThreadMessages` a thread's latest messages with their files, reactions, acknowledgements and the message each answers, however far back. Every change is asked of the message routes, already on Postgres since Phase 6. Instant's rooms are replaced by `lib/server/presence.ts`, a map in the server's memory behind `POST` and `DELETE /api/messages/threads/:id/presence`, and `useThreadPresence` on the device. The old frame's notification bridge is in the new frame.
  **What the work showed.** The plan's "polling every few seconds" was too slow: a device hears of the others only when it asks, and writing counts as writing for a second and a half after the last key, so at four seconds a short burst of typing never showed on the other screen; the first browser run found it. It beats every second, forgets someone after five seconds without word, and keeps one request in flight so a slow connection does not pile them up. The old notification bridge watched each person's own read marker instead of their threads' latest messages: it said "New message" when they read a thread elsewhere and never when someone wrote. The new one watches the threads, and is silent for a muted one.
  **Measured:** against a real Postgres, threads and messages read on a device after the routes wrote them (5 cases), presence on the server (3 unit cases, 2 integration cases and the route), and the bridge (3 DOM cases); in Chromium, Firefox and WebKit, twice each, with each person in a browser of their own, one kid typing in the family thread while another sees them typing, then the message. The whole PowerSync browser suite passes with the bridge in the frame (59, one skipped). Two pages of one Playwright WebKit stalled each other's sync connection, so the test gives each person their own browser, as two devices are. **Not tried:** files on a message, reactions and acknowledgements from the page, oversee mode, opening a group, and the digest, in a browser; presence on more than one app instance, which this deployment does not run.

- **2026-10-19 — Allowance distribution, as the old page.**
  `/allowance-distribution` is the old page with its reads and writes on the data layer. Its periods are worked out by `allowancePeriodForDate`, `choreDaysForMemberInPeriod`, `allowancePeriodDetails` and `upForGrabsClaims`, the old helpers written again over the data layer's chores and completions with their cases ported; `useAllowanceBoard` reads every chore, the unpaid completions and each member's last paid day at one moment; skipping a period is `markCompletionsPaid`, and paying is the finance route already on Postgres, which marks what it paid in the same transaction as the ledger.
  **What the copying turned up.** The old page started looking for periods after the period of the first paid completion Instant returned, in no promised order. It now starts after the last period paid for, and never past the member's earliest unpaid work.
  **Measured:** the ported cases (7); against a real Postgres, the board, skipping, a kid refused, and a payout of 1.43 USD for one weighted chore in a week of seven that writes the ledger and marks its completions; in Chromium, Firefox and WebKit, a parent paying a finished week from the page. **Not tried:** paying several periods at once in a browser, the warnings for an unusual amount, or a member whose allowance is in a unit that is not money.

- **2026-10-19 — The countdown, the routine manager and the task-series pages, as the old ones.**
  `/countdown`, `/routines`, `/task-series` with its new, edit and review pages, and `/my-tasks` are the old components with their reads and writes moved to the data layer; the countdown's four screen files are byte for byte the old ones bar one import. Underneath, written on the data layer's own types: the countdown's runner (each person's queue, when a step may begin, the ring's clock, overrun and abandonment, ahead or behind, the forecast, and the change each press makes) with what its screen says, both old suites ported case for case; the day's runs read with the chore board at one moment; `saveCountdownRun`, under an id worked out from the person and day so two devices make one row, and `finishCountdownStep`, which checks off the chore and moves the run on in one transaction; `saveRoutine` and `removeRoutine`, one change each, a typed step's chore made by the same write that adds any chore; `removeTaskSeries`, `duplicateTaskSeries`, the series grade and the review bins' logic.
  **What the copying turned up.** From midnight to the family day's boundary the day list judged the family's own day past by the calendar date, so a kid could check nothing off; the browser tests found it by running at two in the morning. The manager showed a series grade on a stand-in 0 to 100 scale whatever scale it was given on. My Task Series took yesterday for today west of Greenwich. All three are fixed in the new pages and left in the old.
  **Measured:** 2,392 unit and integration cases pass, among them the ported runner (64), display (18), routine draft (12), routine manager (9), task-series manager (9) and grade (9) suites, and integration cases against a real Postgres through the upload route for runs (8), routines (6) and copying and removing series. The PowerSync browser suite passes in Chromium, Firefox and WebKit, 53 cases with one skipped, over two runs (the whole suite, then the task-series spec once its delete step was pointed at the right button), including a countdown run to its next step, a routine made of typed steps, a series copied and deleted, a hand-in approved from the bins and a kid's My Task Series. **Not tried:** any of it on a phone or tablet; the editor's own pages beyond opening a copy.

- **2026-10-19 — File storage: VersityGW, at `/media/` on the app's own address; the family's files copied to staging.**
  MinIO is no longer published, so the app on PowerSync needed another S3 server. David weighed Garage, RustFS, SeaweedFS and VersityGW and chose VersityGW: an S3 server over an ordinary folder, where each bucket is a directory and each file a plain file, so the files can be looked through and backed up with ordinary tools and outlive the server that wrote them. It keeps what S3 knows about a file, such as its type, as small files in a folder beside it (its "sidecar") rather than in extended attributes, which most copying tools drop. It is `fo-storage` in `docker-compose.yml`, under the `powersync` profile; the live app's MinIO is untouched until cutover.
  **No hostname of its own.** Devices reach the bucket at `/media/` on the app's address, as they reach the sync service at `/powersync/`: no DNS record, certificate or cross-origin rules. A signed link covers the address and the path, so the proxy keeps the path (Caddy's `handle`, not `handle_path`) and the Host header. MinIO had a hostname of its own (`esthree.dat.im`), and its bucket could be listed and read without signing in: an unsigned listing and an unsigned request for a member photo both returned 200 on 19 October. (It was made private on December 25, 2026.) Every read the app makes already goes through a link it signs, so the new bucket is private. The database names files by key, never by the store's address (the export holds no `esthree`), so moving them is a copy and no rewrite.
  **Measured:** a new live test, run by `npm run test:sync:live` against the compose service itself, puts the app's own code through signing an upload form, uploading, reading back by signed link with the right type, a key with a folder in it, listing and deleting; and the store refuses an upload over the limit, one of another type than signed for, an unsigned link and a changed signature. 28 live cases pass. On staging, the 76 files in the live MinIO bucket (105 MiB) were copied with rclone and checked by size, 0 differences, each with its type. Through Caddy on `st.dat.im`, every link the data holds loads from `/media/` by way of the app's `/files/` route and a signed link: 27 member photo sizes, 6 task attachments and 5 history attachments, each with its type; an unsigned request to the bucket is refused. **Not tried:** uploading from a browser on staging.

- **2026-10-18 — The chore day, as the old one: `/chores`, `/chores/all` and `/tasks`, with the task checklist and the series editor.**
  David looked at the first new pages on staging and set the rule they had not met: a new page is the old page, "100% identical … with 100% of the functionality", differing only where the old had an obvious bug. The chore page had been a plain list of the day's chores with no way to add one. It is now the old `ChoresTracker` and everything it draws, each component copied into `components/sync/` with its markup unchanged and its reads and writes moved onto the data layer: the day list and sidebar, the add and edit form, the detail dialog with its assignment calendar, deleting with a look at what it takes, routine rows, the household's moments, countdown pills and warnings, the all-chores inventory and its arranging, the sequence view, and on `/tasks` the task checklist with its update panel and history, and the series editor it opens. The money page gained the "Discuss this" button the old one has, and the family list on every page its XP for today, which the new one had dropped.
  **The day's logic, written again on the data layer's own types.** What the old screens worked out from Instant's nested records is now worked out from the chore, completion, routine and moment types in `packages/data/src/chores/`: which chores fall due and for whom, XP, when in the day each is due and how the list orders them, a routine's row, and the countdown's plan; and in `packages/data/src/tasks/`, the rolling queue, where a task stands, how hand-ins and feedback thread together, a series against its chore's days, and what deleting a task loses. The old shared-core and lib versions stay for the old screens until they go. Every case of their test suites was ported and passes unchanged in meaning: 37 for the countdown's plan, 25 for timing and scheduling, 12 for routines, 26 for tasks. New reads: the chore board (chores, the day's completions and moments, and routines with their steps, at one moment) and task series with everything on their tasks. New writes: marking a chore not done, the household's moments, the sequence view's order, moving tasks on (with the history entry, its files, and the headings above it brought into line), saving a series as one transaction that writes only structure, a task's details, files and response fields, bringing a sitting forward and catching the plan up, and opening a message thread.
  **What the copying turned up.** A parent's grade given in the task dialog was dropped by the old checklist before it reached the save; it is kept now. Taking back a sitting brought forward deleted its history entry; history is never deleted, so it stays. The details popover called a hook after an early return; with its data now in hand there is no early return. Family first names stood in a comment and a test of the old code; the copies use invented names. The service worker kept only the page the app was opened at, so with the chore day at `/chores` a device opened at the home address could not start at `/chores` offline; it now keeps every page of the navigation, and a page's scripts are kept the first time it is visited.
  **Measured:** 2,246 unit and integration cases pass; the new suites above; the board, not-done, moments, task-progress and task-series integration cases against a real Postgres through the real upload route; and in Chromium, Firefox and WebKit against the real sync service, nobody signed in being asked to sign in, a kid checking off their own chore and a sister's, a checkoff made offline sent later, starting offline at `/chores`, and a parent adding a chore through the old form. **Not run in a browser yet:** editing, the detail dialog, the inventory, the sequence view, `/tasks` and the series editor. **Not built yet:** the countdown runner and the routine manager, the task-series manager, `/my-tasks` and review, and the dashboard settings panel.

- **2026-10-18 — A kid checks off a brother's or sister's chore, and is named on it.**
  David answered the question left open: an older child marks off a younger one's chore when it is done, since the younger ones have no device, and this is "a normal and very important part of the app". The write rules now let a kid check off and uncheck any completion. It stays the person's whose chore it is; `marked_by` names whoever else made the change, and a write that names nobody, or someone else, is refused as not theirs. The data layer writes `marked_by` on every change, not only when a completion is first made, so a completion checked off again by its own person stops naming the sibling who had marked it. The rules before this were stricter than the Instant ones, which let a kid make a completion for a sibling though never change it after; that is now fixed, and the write-rules section says so.
  **Measured:** the policy's cases for a kid checking off, unchecking and taking over a sibling's completion, and refusing one that names nobody or someone else; on a test device a kid checks off a sister's chore, the row is hers with him named, the history names him, and the upload route accepts it.

- **2026-10-13 — The money page, new: a member's envelopes, deposits, withdrawals, transfers and their history.**
  `/familyMemberDetail` has its new version under `components/sync/money/`: the family list with what each member holds, and beside it one member's envelopes with the combined balance, the deposit form, withdrawing, transferring between envelopes and to another person, adding, editing and archiving an envelope, the allowance settings and the transaction history. Each is the old component over the data layer. Three small forms are shared by both apps as they were; they no longer require the database they never used.
  **What works differently, because of where things are kept.** Every change to money is asked of the server and arrives back by sync, so the page shows it a moment after the server has it and never before; the old page did the same through the same route. The combined balance is worked out on the spot from the exchange rates the device holds, and where one is missing or more than two hours old the server is asked for newer ones in the background. The old page fetched rates from the browser and wrote them to the database itself. A parent opening the page asks the server to check each balance against its ledger once; the old page replayed the ledger on the device. The pure sums the screens need are in `lib/money.ts`, which asks nothing of anybody.
  **Measured:** in Chromium, Firefox and WebKit, against the real sync service: a parent opens a kid's money, the server makes the kid's first envelope and it appears, a deposit shows in the envelope's balance and in the list beside it, and the ledger holds the one row. 26 browser cases pass in all. **Not done:** allowance distribution, which needs the chore day's sums; and nothing here has been used on a real device.

- **2026-10-13 — Money on a device: the reads, and the three things a device may change.**
  The finance area of the data layer, written on PowerSync alone. Reads from the device's own database: `useEnvelopes(memberId?)`, each envelope with what it holds and whether it is its member's default; `useLedger({ envelopeIds, limit })`, newest first; `useExchangeRates()`. What a device changes itself: `updateEnvelope`, for the name, description and goal, with its entry in the family's history; and `setDefaultEnvelope`, which works with no connection. Everything else is `requestFinance`, which asks the route written earlier today, and `refreshExchangeRates`. `findExchangeRate` finds a rate among those last fetched, directly, turned round, or through the currency both are priced in. It asks nobody: the old helper fetched rates from the device and wrote them back, and that is the server's now.
  **The tests go the whole way round.** A test device is given the app's real route handlers as its server, under a real session, so a case reads: ask the finance route for an envelope and a deposit, find nothing on the device because the device wrote none of it, deliver what the server holds, and read the envelope and its balance. The case the earlier entries kept pointing at is shown end to end: a kid chooses a default on a device that has not heard the envelope was archived, the server refuses the choice as made too late, and the device is put right.
  **Measured:** five cases. **Not built yet:** the money screens.

- **2026-10-13 — The rest of Settings, new, and the chore catalogue under it.**
  The new Settings page now has every section of the old one but the dashboard's own: the family list, the theme, currencies, household scheduling, the countdown, grade types and the Apple Calendar panel. Household scheduling and grade types are the old panels over the data layer; the calendar panel is the old one sending the session where it sent an Instant token, and reads the status the Postgres routes give.
  **The chores area has its catalogue**, written on PowerSync alone: `useChores()`, and `addChore`, `updateChore`, `removeChore`, `reorderChores` and `setChoresTiming`. A chore's timing is one value in the app and nine columns in the database, and a change of mode writes all nine, so nothing the old mode used is left behind for a check to refuse. Its assignees are set as a list: who is no longer named goes, who is new is added, and each takes their place. **Grade types** are an area of their own: `useGradeTypes()` and four mutations, with the rule that there is one default kept in the order the writes are sent.
  **Measured:** four cases for the catalogue and three for grade types, on a real local database with a real Postgres behind the upload route. **Not seen in a browser.** The dashboard's settings wait for the dashboards.

- **2026-10-13 — The family list, new: adding, editing, ordering and removing a member.**
  `components/sync/family/FamilyMembersList.tsx` is the old list's interface over the data layer, and it is on the new Settings page with the theme selector. The family area gained its mutations, written on PowerSync alone: `addFamilyMember`, `updateFamilyMember`, `reorderFamilyMembers`, `removeFamilyMember`, and two that ask the server, `setMemberPin` and `signOutEverywhere`. The finance area gained `requestFinance` and `ensureFirstEnvelope`.
  **What works differently, because of where things are kept.** A member is saved first, on the device; the photo, the PIN and the first envelope each need the server and follow, each saying so if it does not go through, where the old form wrote all of it in one transaction or nothing. A PIN is typed and sent to the server, which keeps the hash; the old form fetched a hash and wrote it from the device. The list no longer works out balances and today's points itself: the page that knows them hands them over, and Settings shows neither.
  **A second boundary test.** `test/contracts/new-app-boundary.contract.node.test.ts` follows everything the new app imports, to the end, and fails if any of it reaches InstantDB. It found the shared member row importing a formatter from the old money module, so balance formatting moved to `lib/money-format.ts`, which both apps use.
  **Measured:** eight cases on a real local database with a real Postgres behind the upload route: who may add, change and remove, that a change sends only what changed, that removing closes the gap in the order, and that a PIN waits for the member to reach the server. **Not seen in a browser.**

- **2026-10-13 — The new app has a frame: one layout, the old header and navigation, and pages at the old addresses.**
  What was one screen at `/sync` is now a layout under `app/sync/` that every page of the new app is shown in. It starts the session manager, signs the device in, points the data layer at the signed-in person's database, and draws the header the old app has, with the same navigation, the sync badge and the person switcher. A screen reads who is signed in from `useSession()`. Pages so far: the day's chores, at `/` and `/chores`, and the two settings panels that were already on the data layer, at `/settings`. Every other address shows a page saying it has not been moved yet, so the navigation is whole from the start and nothing moves when a page arrives.
  **On a PowerSync deployment the middleware shows these pages at the old pages' addresses**, by rewriting the request and not by redirecting, so `/settings` stays `/settings`. The root layout tells which frame a page needs from the route that was matched, not from the address.
  **For the areas to come**, which are written on PowerSync alone: `powersync/current.ts` holds the signed-in person's device; `powersync/rows.ts` adds, changes and removes one row, asking the write rules first and putting values in the device's form; `powersync/server.ts` asks the server for what only it may do, as the signed-in person, and says plainly when there is no connection.
  **Measured:** `npm run test:sync:e2e` in Chromium, Firefox and WebKit: 20 pass, among them a kid reaching `/settings` through the navigation and being told it is a parent's, a parent stepping in on that page and seeing it, and a page not yet moved saying so. The one skipped is WebKit starting with no network, as before. Not seen on a real device.

- **2026-10-13 — David's decision: new screens beside the old. The plan's Phase 1 is closed where it stands.**
  With the server finished, what was left was the screens: about 95 files and 75,000 lines that read InstantDB directly. The plan had each of them edited in place to read through the data layer, with every area of that layer written twice, over InstantDB first and PowerSync after. David was asked whether to do that or to build a second version of each page straight on PowerSync, and chose the second.
  **What it means.** Each page gets a new version under `app/sync/`, in the frame the slice already has, and is shown only on a deployment whose clients are on PowerSync: staging now, production at cutover. The old screens are not edited. They are frozen, and deleted at cleanup. A fix goes into the new screen; it goes into the old one too only when the family cannot wait for cutover. No further area of the data layer gets an InstantDB implementation: a new area is its types, reads and mutations written directly on the device's database, with no seam to be removed later.
  **What it costs and saves.** Until cutover the repository holds two versions of each screen, and a change the family needs at once is made twice. It saves the InstantDB adapter for every remaining area, about half the data code, and it means the family's daily app is not being rebuilt under them: nothing in it changes until the day it is replaced. David checks new screens on staging with a copy of the real data, not area by area on the live app.
  **What changes in this document.** [How the app gets there](#how-the-app-gets-there), [Phase 1](#phase-1--the-data-layer-over-instant), [Phase 7](#phase-7--the-data-layer-on-powersync) and [working on main](#working-on-main-while-this-is-in-flight) are revised below. Settings, units, the roster's read and the chore day keep the two implementations they already have, because screens the live app uses already read through them.

- **2026-10-13 — The file actions take a session, which finishes the server's services bar two report scripts.**
  The server actions behind the file screens, and the avatar route, now know a parent from one of the app's own sessions as well as from an Instant token. The sweep of unreferenced uploads reads which files are still pointed at from Postgres when it was asked under a session. The phone's file routes ask only for an activated device and needed nothing. With this every route and action the app's screens call has a Postgres side: finance, messages, calendar sync, the content queue, exchange rates, Shortcuts, PINs, sessions and files.
  **Left in [Phase 6](#phase-6--the-server-on-postgres):** the two report scripts, which a developer runs by hand and which still read InstantDB. They are rewritten with the cleanup, when there is a production Postgres for them to read.
  **Measured:** two cases under a session beside the existing thirteen for Instant tokens.

- **2026-10-13 — The calendar import on Postgres.**
  `lib/server/calendar-sync.ts` connects the Apple account, records its calendars, and runs the import; the five calendar-sync routes serve it on a deployment whose clients are on PowerSync, to a parent's session or to the scheduled job's secret. The parser, the CalDAV client and the polling plan are shared with the Instant service, unchanged. The test for whether an event falls in a run's window moved out of the Instant repository into `lib/apple-caldav/window.ts` so both can use it.
  **One run at a time is an advisory lock**, taken on a connection the run keeps for as long as it lasts. There is no lock table, no expiry to guess, and nothing to clean up if the server stops mid-run.
  **An event that has not changed is not written.** Whether it changed is decided by comparing what the account sent with the row the database holds, column for column, not by a fingerprint. That matters at cutover: the fingerprints an InstantDB export carries were made another way, and comparing them would have rewritten every imported event once and put an "Updated event" entry in the family's history for each. A test sets every fingerprint to something else and shows a full run change nothing. What the import alone knows about an event is in its own table, which no device is sent, so a quiet run sends devices nothing.
  **What differs from the Instant service, on purpose.** A calendar's time zone is kept as its name; the account sends a whole description, which had been stored as it came and then given to the parser as if it were a name. An occurrence is held to its repeating event by a foreign key, so one whose event did not arrive is not written. The screens are told about the account without its encrypted password, which the Instant routes returned. The log of runs is pruned as the import of the export was: a month is kept, and any run that failed or changed an event.
  **Measured:** twelve cases on the in-process Postgres against a pretend account that hands over real iCalendar text, covering a timed event, a day's event, a repeating one with a changed occurrence, a change, a removal, a repair, a failure and the skips; and on Postgres 17, two runs asked for at once, of which one ran and the other was told so. **Not run:** against a real Apple account. The calendar worker in the compose file calls the same route with the same secret, so it needs no change; that is read, not tried.

- **2026-10-13 — Exchange rates, the content queue and Shortcuts on Postgres.**
  Three small services, each beside its Instant version: `lib/server/exchange-rates.ts`, `content-queue.ts` and `shortcuts.ts`. Exchange rates are served to a request made under a session. The other two are called by things that have no session, a scheduled job and an iOS Shortcut holding its own token, so their routes ask the deployment which backend its clients are on and serve from Postgres when it is PowerSync.
  Each is shorter than what it replaces because the database does the keeping: a rate is one row for a pair of currencies, brought up to date in place; adding to a queue and moving it on hold the category's row, so two at once cannot both be last or both go live; a shortcut's chore and who it is for are written together.
  **Measured:** eleven cases on the in-process Postgres, the routes among them, one driven as a phone and then as a shortcut with only its token. **Not done:** the queue's `loop_when_empty` is carried and still read by nothing, as before.

- **2026-10-13 — Identity: a PIN is set by the server, a parent can sign someone out everywhere, and a phone can reach what it needs.**
  `PUT /api/auth/pin` sets or removes a member's PIN for a parent. `DELETE /api/auth/members/<id>/sessions` ends every session that member has. Both need a parent's session.
  **A phone could not have reached most of the new routes.** A phone has no activation cookie: it proves itself with a token in `Authorization`, which only a route can check, and the middleware turned away every API request without the cookie except those under `/api/mobile/` and `/api/calendar-sync/`. The routes that check the device themselves are now named in one list, and the middleware lets a request through to those: the session, sync and configuration routes, finance and messages. A test fails if a route under one of them stops making the check. In making the list exact it turned out that a name without a trailing slash would also have let through any route whose name merely began with it; such a name now means one route.
  **Read, not measured:** by the same reading the phone's message and finance requests, which go to `/api/messages/` and `/api/finance/mutations` with only that token, are turned away by the live app's middleware today. Nothing here has run a phone, so this is an inference from the code. If messages or money changes have been failing on the phones, this is why, and it is fixed by this change for both backends.
  **Measured:** six cases, among them a request with a device token and no cookie signing in and sending a message through the real route handlers. **Not done:** the screens that would call the two new routes, and the files, calendar, content, exchange-rate and shortcut routes, which still authenticate with Instant.

- **2026-10-13 — Messages on Postgres.**
  `lib/server/messaging.ts` is the messaging service. Each of the twelve message routes serves it to a request made under the app's own session, and the Instant service to any other. What had to be looked up and compared is now a constraint: one thread for a key, a person in a thread once, a reaction and an acknowledgement once, and a message once for the word its device gave it. That last index is new, and makes sending a message twice after a lost answer one message. The import clears the word from a second message that carries it.
  **The family's thread and the parents' thread are kept by the database.** A trigger puts each new member in the first, and each parent in the second, as they are added. Someone who stops being a parent leaves the parents' thread and stops watching any thread they were only looking in on, which nothing did before. The service makes the two threads if they are missing and no longer touches them on every send.
  **What differs from the Instant service, on purpose.** An answer is small: the ids of what was made, not the thread or message with everything attached, because a device reads those from its own database. A message is given the server's time, never the device's. A reply must answer a message of its own thread, and a place in a thread must be at one of its messages; both were unchecked. Pinning a thread that is pinned keeps the time it was pinned at. A removed message cannot be edited. Nothing can be changed while writes are frozen.
  **Measured:** 22 cases on the in-process Postgres and one race on Postgres 17: eight requests at once for the same direct thread made one, eight sends at once of one message sent one, and twelve people talking at once left the thread naming the newest message. **Not done:** no screen calls it; and notifying a phone, which reads `push_devices`, is not built on either backend.

- **2026-10-13 — Money on Postgres.**
  `lib/server/finance.ts` is the finance service as [the money rule](#money-is-written-only-by-the-server) describes it. One request is one database transaction: it locks the member and envelope rows it will touch, in one fixed order, checks what it finds, and writes the ledger row, the balance and the history entry together. `/api/finance/mutations` serves a request made under the app's own session from it, and a request with an Instant token from the Instant service as before, so the live app is unchanged. `reconcile` is there, for a parent. The request and result types are the start of the data layer's finance area, in `packages/data/src/finance/types.ts`.
  **What differs from the Instant service, on purpose.** Asking for a member's first envelope twice makes one: the second request is answered with the first's envelope. A member's first envelope is their default whatever was asked. Both rows of a transfer name where the money came from and where it went, where one named each. An envelope holds no row for a currency it holds none of. Summaries in history are formatted as US English whatever the server's locale. The shared kid session can change no money, having nobody's envelopes.
  **A default envelope that has been archived cannot exist.** Two triggers hold it, whoever writes: a member cannot be given an archived envelope as their default, and a default cannot be archived. A device that chooses an envelope after it was archived elsewhere has the choice refused as made too late. This was the check the earlier entry left for this phase.
  **Measured:** 25 cases on the in-process Postgres, and four races on Postgres 17 in `npm run test:sync:live`: twenty withdrawals at once from an envelope holding ten, thirty transfers at once in both directions between two envelopes, one allowance period and one first envelope each asked for six times at once, and an archive among sixteen deposits. In each, nothing was paid twice or lost and every balance matched its ledger. The real export still imports and verifies with the new migration. **Not done:** no screen calls the new service yet, since the finance screens are still on Instant; and the lock in `lib/finance-mutation-lock.ts` stays for the Instant service until it goes.

- **2026-10-13 — Three answers from David, and what each changed.**
  **Backups are files, and getting them off the machine is his.** He will have the folder of dumps taken care of by his own means. The plan had the app copy them to an rclone remote and complain daily until one was set. It still can, but a deployment may now say `BACKUP_OFFSITE_REMOTE=external` instead: something else looks after the folder, the nightly job leaves it alone, and the health report stops asking. Set to nothing, it still asks, because for someone who has arranged neither the dumps are on the disk they describe.
  **A completion that was unchecked may be taken by another kid.** This was the one rule looser than today's that he had not been asked about. Yes: the app is for a family where people help each other.
  **Other people must be able to move with nobody's help.** The answer is in the entry below and in [the upgrade guide](upgrade-from-instantdb.md).
  One question back to him is open. Today a kid signed in as themselves cannot check off a chore for a brother or sister: Instant refuses it, and they can only do it by switching to that person on the device. The rules here keep that. He described kids checking off chores for each other as part of how the app is used, so whether a kid should be able to do it under their own name is asked, not assumed.

- **2026-10-13 — Staging is running on David's server, and the way to it was wrong in three places.**
  David followed the staging guide and it failed. The guide assumed nginx on a Docker network shared with the live app, in the live app's folder. His server is NixOS with Caddy on the host, staging has a checkout of its own, and the live app is on another machine. Three things were wrong, and each is fixed.
  Started plainly in its own folder, Compose tried to start the live stack and stopped on MinIO's images, **which can no longer be pulled from Docker Hub at all**. Staging now shares nothing with the live app: its own folder and `.env`, its own image, its own network, two ports on localhost for the host's proxy, and no file storage. `setup-env.mjs --staging` writes the whole `.env`, so every step is plain `docker compose`.
  The image would not build, because the live app's pages are compiled into it and stop the build when there is no InstantDB app id. Staging's build is given a placeholder. That the build needs an id at all is a wrinkle of having both backends in one image, and goes with the Instant code in [Phase 9](#phase-9--cleanup).
  The import could not read the export, because the folder had been closed to everyone but David and the container runs as someone else. It runs as him.
  **What is running there now**, set up over SSH at David's word: the app, Postgres and the sync service; the real export imported, 50 tables and 13,629 rows, with the same 158 rows held back as everywhere else; clients told to use PowerSync. Asked from the server itself, the app activates a device, leads it to `/sync` and signs it in, and the sync service takes the app's token and sends the family stream: by table, exactly the rows the import loaded. **That is the comparison of a device's data with the real data that the entry above said had not been made**, by count and not field by field.
  The Caddy rule was run here before it was needed there: a Caddy carrying it stood in front of the sync service and all 17 live tests passed through it, by WebSocket and by HTTP streaming.
  **(you)** One line stands between this and a device. In the NixOS configuration the matcher is defined as `@budgeter` and used as `@family-organizer-staging`; until they agree, `st.dat.im` is answered by the wildcard site with an empty page. Changing a server's system configuration is not something done for you.
  **(you)** MinIO's images being gone from Docker Hub means a fresh install of this app, anyone's, no longer starts, and the live app's server has only its cached copies. That is not part of this move and needs its own decision.

- **2026-10-13 — Every write rule is shown by a write: who may add, change and remove a row of each table a device may write.**
  [Phase 5](#phase-5--sync-and-the-write-rules) asked for a behavioral case for every cell of Appendix B. `test/integration/server/write-rules-matrix.node.test.ts` is that: 37 tables, by three kinds of write, by four kinds of person — a parent, the kid a row belongs to, another kid, and the kid session a shared device rests on. Each cell sends the write through the upload route to a real database and then looks at the database: the row is there, changed or gone exactly when the cell says it may be. A second list covers the part of a row a person may not change though they may change the rest. Breaking one rule on purpose failed exactly its one cell.
  The 34 refusals the live Instant matrix asserts were checked off against it one by one. 30 are cells or columns here. Three are about a table that is not carried. One, a second payout with the same key, is a constraint of the database and is shown with the import. The matrix also holds the list of writable tables to the rules file, so a table added to one and not the other fails.
  What a device does when it lies or is late — sends an existing row as new, deletes and re-creates, retries after a lost answer, races another device — is shown on completions, where it matters most, by the upload tests and, for the race, on Postgres 17 by the live tests. It is not repeated for every table: the route treats every table alike.
  The matrix runs on the in-process Postgres, which is Postgres itself built to run inside the test and has one connection. "A real Postgres" in the plan's sense, with two connections, is the live suite.
  The record of uploads is pruned after ninety days, at most once a day for each running server, on the back of an upload.
  Left in Phase 5: nothing that is known. The sync configuration was completed with the schema.

- **2026-10-13 — The nightly jobs and the health report are in the compose file, which finishes what [Phase 3](#phase-3--the-schema-and-the-data) can do without David.**
  Postgres and PowerSync were already in `docker-compose.yml` under their profile, with the cap on what replication may hold back. What was missing was everything that keeps the data once Instant is not keeping it.
  `scripts/powersync/nightly.sh` runs three jobs from the host's scheduler, each a service that does nothing until called: a dump of the database, checked by reading it back; a copy of the dumps to an rclone remote; and the compaction PowerSync asks for. It is the arrangement Budgeter's backup already uses. Each job records that it finished in a small table, and nothing is recorded that did not happen: the script stops at the first failure.
  `/api/health` now says, for a deployment with a database, whether the sync service is connected and how far behind, and how old the newest backup, off-machine copy and compaction are, with a sentence for each thing that wants attention. A deployment still on InstantDB gets the answer it always got.
  **Run for real, on this machine, against the throwaway stack:** the script made a dump, skipped the copy with a plain message while no remote was set, and compacted; run again with somewhere to copy to, it copied and recorded it. The dump restored into an empty database with every table. The health report read a real replication slot as connected and a few hundred bytes behind.
  **Not run:** the script from a real scheduler, on David's server; a copy to a real remote; a restore of a dump of the real data with devices holding older local databases, which is a rehearsal item in [Phase 8](#phase-8--rehearsal-and-cutover).
  **(you)** Two things are yours: who gets the copies off the machine, and a line in the server's crontab once Postgres is in production. *Answered the same day: David's own backup takes the folder, which `BACKUP_OFFSITE_REMOTE=external` now says.*

- **2026-10-13 — The calendar and what only the server keeps have their tables. The schema is whole, and the real export imports into it and verifies.**
  Four tables for the calendar — events, whom each is for, tags, and what is tagged — and six that never reach a device: the calendar import's accounts, calendars, per-event notes and log of runs, Shortcut tokens, and push devices.
  **An event's time is what it is.** An all-day event has two days, the second the day after its last, as iCalendar has it. A timed event has two instants. A row has one pair or the other, and the flag that said which is gone, as are the year, month and day Instant kept beside the start so that it could find an event by its day. The verification shows those three can be read back from the start, in the event's own time zone, for every one of the 248 events.
  **How an event repeats is held once.** The rule, the occurrences added and the occurrences taken out were three attributes, and then the same three again written out as lines, and the app read both in case they differed. They are a rule, without its `RRULE:` label, and two lists of text, an occurrence named as iCalendar names it. On the real export the two copies agree on every event; where they would not, the import keeps what either holds. A list of text is a new kind of column for the rules and the upload route, and it is handed to the database as JSON, because a hand-built list would break on a comma.
  **A changed occurrence points at its event.** It named the event either by id or by what the calendar it came from calls it, and the screens tried both. It is a foreign key, with which occurrence it replaces beside it, unique between them.
  **What the import knows about an event is kept off the event.** Every run, the import stamps each event it sees again with the time it saw it. On the event's own row that would send the event to every device every few minutes for nothing. The stamp, the etag and the hash are in a table of their own that is not published; the event keeps the six things a screen reads about where it came from. Through the real sync service, the import touching its notes sends a device nothing.
  One thing the data had wrong. 33 events and all 12 calendars held, where the name of a time zone belongs, a whole iCalendar description of one, several lines long. The name is taken out of it.
  The log of runs is 61,111 of Instant's 64,895 rows. **The last thirty days are carried, and from before that only the runs that failed or changed an event: 8,679 rows in, 52,432 left behind.** A run in which nothing happened says nothing once it is a month old. Pruning it as the app runs comes with the import's rewrite in [Phase 6](#phase-6--the-server-on-postgres).
  The rules are today's: parents write events, tags and whom an event is for, and kids read. The plan could have closed the columns that say where an event came from to devices; it has not, because a parent's device may write them today and closing them was not asked.
  **The whole export now imports.** 50 tables are loaded from 45 of the export's 51 entities, on the real Postgres 17 as well as the in-process one, and all 102 checks pass. The other six entities are left behind on purpose, and the import now says so by name and count instead of passing over them: Instant's own `$users`, the retired `choreManualStarts`, the lock table, and three that no code uses and that hold nothing. An entity it has never heard of is reported. Held back: the 46 completions and the 112 rows of deleted tasks, both for David to confirm. Nothing else is held back and no stored attribute is unaccounted for. With the real data in it, the sync service replicated every published table without an error; what a device then holds was not compared row by row with the real data, only with the fixtures.
  Left in [Phase 3](#phase-3--the-schema-and-the-data): Postgres and PowerSync in the production compose file with backups, and the reverse proxy, which is David's. `client_checkins` is not made yet; it belongs to the readiness build in [Phase 8](#phase-8--rehearsal-and-cutover).

- **2026-10-13 — Messages have their tables and their two streams, and a device is sent the threads its person is in and no others.**
  Six tables: threads, who is in each, messages, their files, reactions and acknowledgements.
  What changed shape. Three keys that stood in for uniqueness are gone: who is in a thread is keyed by the thread and the person, a reaction by its message, person and emoji, an acknowledgement by its message, person and kind. A thread's own key stays, because it is what makes a thread the one of its kind: the family's, the one between two people, the one about a chore. Three columns existed only to be searched or sorted on and are not carried: a thread's lower-cased title and its search text, which nothing ever read, and each member's copy of when the thread last had a message, which the list of threads can take from the thread. Pinned was a flag beside the time of pinning; a thread is pinned while it has that time. Each reference that Instant held twice, as an attribute and as a link, is one foreign key.
  **How far someone has read is held to a message of that thread.** Nothing checked that it was, and on the real export three members' places name a message of a different thread. No screen reads the value, only the time beside it, so the three are left empty and the time is kept. The message routes will have to pass a message of the thread, or the database refuses it; that goes with [Phase 6](#phase-6--the-server-on-postgres).
  The streams are the two the plan named. `messaging_member` sends a person the threads they are in, with the other members, the messages and what hangs off them; `messaging_parent` sends a parent everything. Membership is a subquery, two deep for a message's files, reactions and acknowledgements, and **the sync service takes them as written**. Nothing had to be copied onto a row for the sake of the query.
  No device writes any of it. The six tables are not among those a device may send, so a write to one is refused as malformed, a parent's included, which is what the Instant rules do today.
  On the real export: 14 threads with 44 memberships, 42 messages of which 4 are removed, 3 files, 3 reactions and 1 acknowledgement load and verify, with nothing held back.
  Through the real sync service: a kid is sent their own thread and nothing of a thread they are not in; a parent is sent every thread; the kid session a shared device rests on is sent none. Someone added to a thread is sent what was already said in it, with its files, and someone removed loses it from their device. A message a kid writes into their own device's table, under a parent's name, is refused and disappears.

- **2026-10-13 — What the family posts, the dashboards, and the files on a history entry have their tables.**
  Ten tables: announcements, the content queue and its categories, house rules and their versions, the files on any of those, the family dashboard's layouts and widgets, each person's own dashboard arrangement, and history attachments, which finishes history.
  What changed shape. Whether an announcement is showing was a flag kept beside the time it was taken down; it is showing while that time is empty. A rule named its current version by an id that nothing checked; it is a foreign key, held to a version of that rule. One table of files served three owners through three links; it has a column for each and a check that exactly one is set. A person's dashboard arrangement had an id of its own and a link to its person, one to one; the person is its key.
  **A rule and its first version each name the other**, so neither can be written first. The check between them is put off to the end of the transaction, and the upload route now makes every put-off check itself, after the last operation, so that a failure is a refusal like any other. Left to the commit it would have been an error, and the device would have retried it for ever. The import puts off the same checks while it loads.
  The rules are today's: parents write all of it, except that anyone signed in may arrange a personal dashboard and add a file to a history entry. A rule's version is added by a parent and never changed or removed; a history file likewise, by anyone.
  On the real export everything loads and nothing is held back: 1 announcement, 2 categories, 4 queue items, 4 rules in 6 versions, 3 files, 5 layouts with 75 widgets, and 5 history files. Nobody has arranged a personal dashboard.
  Through the real sync service, a parent's rule and its first version go up in one transaction and reach a kid's device, and a kid's arrangement goes up under the kid's own id.
  One thing to remember when reading JSON on a device: it arrives as Postgres writes it out, which is not byte for byte what was sent — `{"format": "24h"}` with a space. A document is compared after parsing, never as text.

- **2026-10-13 — Money has its tables, and the ledger adds up after the move as it did before.**
  Four tables: envelopes, what each holds, the ledger, and cached exchange rates; and one column on a member, their default envelope.
  What changed shape. An envelope's balances were one JSON value, a currency to an amount; they are a row for each envelope and currency. Which envelope is a member's default was a flag on every envelope; it is one column on the member, and the database holds it to an envelope of that member's own, so a kid who points theirs at a sibling's is refused by the database itself. A ledger row named who made it twice, as Instant's principal and as a family member; it keeps the family member. It is written once and never changed, so it has no time of last change. An exchange rate is keyed by its two currencies, where a string of the two joined stood in.
  What a delete does. Nothing the ledger points at can be deleted: not an envelope, and so not a balance from under one. A member who leaves the family leaves their envelopes and their ledger, with nobody's name on them, which is what happens today.
  The rules are the money rule David approved. A device may change what an envelope is called, its description and its goal — a parent on any, a kid on their own — and choose a default. It cannot create, archive or delete an envelope, and has no way at all to send a balance or a ledger row: those tables are not among the ones a device may write. The plan asked that a default also be an envelope that is not archived; that part is not enforced yet and goes with the finance routes in [Phase 6](#phase-6--the-server-on-postgres), which are what archive one.
  The plan had a second timestamp on a ledger row, assigned by the server, to order by. It is not needed: from cutover only the server writes a ledger row, so `created_at` is the server's.
  On the real export: 18 envelopes, 10 balances and 38 ledger rows load, and nothing is held back. Every amount is compared as the number it is, with no rounding. Each envelope's ledger adds up to the same total in every currency before and after, each envelope agrees with its ledger exactly where it did — which is everywhere — and each member holds the same in each currency.
  **(you)** Two things to know. Four envelopes belong to nobody: their members were deleted. They hold nothing, two ledger rows point at them, and they are carried as they are. And one member has four envelopes all marked as the default. The app uses whichever it is handed first; the import keeps the first as the export lists them, which may not be the one the app has been using. Look at that member's default after an import, on staging.
  Through the real sync service, a kid's device is sent its envelopes, balances and ledger, an amount with part of a cent arriving as it is. The kid renames an envelope and makes it their default, and both go up. A kid who writes a thousand dollars into their own balance on the device has it refused and put back.

- **2026-10-13 — Task series have their tables.**
  Eight of them, by the same list as before: grade scales, series, tasks, the files on a task, what a task asks for when it is handed in, updates, the files sent with an update, and the answers given.
  What changed shape. A task's state is one column. It used to be a workflow state with an older done-or-not flag behind it for rows that had none, and the app read one through the other; the import resolves that once and the flag is gone. A task belongs to exactly one series and goes when its series goes, which is what both editors already did by hand. A series' start and end are days. They were stored as the instant of midnight where the family lives, which in UTC is the evening before; the import takes the day whose midnight is nearest, so it comes out right in any time zone. The series manager today reads the UTC day from that instant, which for this family is a day early; the editor reads the local one. The column holds what the editor shows. At most one grade scale is the default, by a constraint. An answer is unique to its update and its field. A task's prerequisites were declared as a link, never stored and never read, and are not carried.
  The rules are today's. Parents write series, grade scales and response fields. Anyone signed in writes updates, answers and files, and changes a task. Joining a task to a series is the parent's, as the link rule has it today: a kid neither adds a task to a series nor moves one to another.
  On the real export: 2 series, 29 tasks, 97 updates, 13 response fields, 38 answers and 6 files load and verify, with 2 grade scales. **Held back: 112 rows that belonged to tasks deleted in March 2026** — 32 updates, 28 response fields, 44 answers, 7 task files and 1 file on an update. Instant kept them when their task went; the app can reach none of them. They are in the file beside the import's report, like the 46 completions, and **(you)** this is the same call as that one, to confirm or overrule. The eight files they name are still in object storage.
  Through the real sync service, a kid's device is sent a series whole, what the kid hands in — the state, the update, the answer and a file — goes up in one transaction and is stored, and a task the kid invents is refused and disappears from the device again.
  `scripts/migrate/rehearse.mjs` is new: it imports an export into a Postgres that lives only inside the process, verifies it, and throws it away. It needs nothing installed, so it is the quick way to find out whether an export will import, here and for anyone else moving their own data.
  One correction to this log. An earlier entry named some of the 46 held-back completions' chores by their titles. Those are the family's words and this repository is public; they were taken out of the entry and out of the commits that carried them before anything was pushed. Held-back rows are described here by count and kind, never by content.

- **2026-10-13 — The rest of the chore area has its tables: routines, their steps, the day's routine markers, and countdown runs.**
  The first step of [Phase 3](#phase-3--the-schema-and-the-data), taken by following the list the slice left for adding a table: a migration that also adds the table to the publication, its columns in the stream, its table in the device's schema, its rules, and its part of the mapping and the verification. Each of those is held to the others by a test, and they caught the one thing that was forgotten.
  A routine's steps were an entity of their own carrying a position; they are the join between a routine and its chores, with the position on it. A routine marker's status was keyed by a string of its day and its marker joined together, stored beside both; the day and the marker are the key. A countdown run keeps the id worked out from its person and day, with a constraint behind it that there is one run per person per day. Its list of skipped chores is an array of ids.
  A key made of two parts is now read part by part, each as its column's kind, so a marker's key must hold a real day. The rules gained a kind for a list of ids. A kid starts and drives their own run and nobody else's, as today; whose run it is and for which day cannot be changed by anyone.
  On the real export: 1 routine, 10 steps and 8 marker statuses load and verify, and there are no runs. Through the real sync service, a device is sent a routine's steps and a day's marker under their two-part keys, and a kid's run goes up and comes back with its list intact.
  One caution from doing it. The live test was once pointed at a stack that still held the real import, and its first failure printed real first names into a terminal. Nothing was written anywhere. The live tests now refuse to run against any family that is not their own fixture.

- **2026-10-13 — The slice has a web client, and it runs in three browsers against the real sync service.**
  `/sync` is the app on PowerSync as far as it is built: a day's chores, checked off and unchecked, and the currency and countdown settings, with a person switcher, a sync badge and the list of changes that did not go through. Underneath is everything the entry below describes, with nothing stood in for.
  **How it sits beside the live app.** The root layout no longer hard-wires the InstantDB frame. A small shell picks the frame by page: every existing page gets the InstantDB frame as before, loaded on demand, and `/sync` brings its own. What the server sends for a live page is unchanged: the same "Connecting to family data" splash, rendered by the same provider. The data layer's InstantDB binding moved from `lib/data.ts`, where importing any hook opened a connection to InstantDB, into that frame. A deployment started with `DATA_BACKEND=powersync` sends every page to `/sync`, because its other pages still need InstantDB.
  This is narrower than the plan's "the server tells each client which backend to use". Which frame a page gets is decided by its address, not by a switch a running client obeys, and that is enough for a slice with one page. The switch, with its checks and its freeze, is still [the cutover protocol](#the-cutover-protocol)'s to build. `/api/client-config` and the `installation` row it reads exist, and `/sync` refuses to start unless they say PowerSync.
  **In the browser.** The database is kept in the browser's private file system where the browser allows it, in IndexedDB where it does not, and in memory as a last resort, which the app says plainly. The connection is a WebSocket. The page asks the browser to keep its storage. A browser missing what the client needs is told what is missing. A parent who stepped in on a shared device is signed out after fifteen idle minutes, as now.
  **`npm run test:sync:e2e`** builds the app and runs it in Chromium, Firefox and WebKit against a throwaway Postgres and the PowerSync service in Docker. A device with nobody signed in is sent the family and its chores. A kid checks off a chore: it shows at once, reaches the server, and is there in a second tab, and unchecking it in the second tab unchecks it in the first. A chore checked off with no network waits, counted in the badge, and is sent when the network returns. A parent steps in with a PIN, checks off for a kid, and is signed out back to the kid. The wrong PIN signs nobody in. All of them pass in all three.
  **Two faults it found**, neither of which any test without a browser could have. The sync address reached the client with a trailing slash, which the client refuses, so nothing synced anywhere. And the app waited for the sync connection before showing anything. Where a browser lets only one tab hold the connection, which is what WebKit did here, a second tab's turn never came and it sat at "Starting". The connection is no longer waited for: the second tab shows what the shared database holds, and what it writes goes up through the tab that is connected. This is the first time two tabs have been seen working in WebKit with both of them live; the spike's second tab was never connected.
  **A race, run for real.** The live test now sends two kids' claims for one chore at the same moment, twenty times over, on a real Postgres: one holds it every time and the other is refused. One transaction sent three times at once is applied once.
  **Staging.** `docker-compose.staging.yml` runs a second copy beside the live one, from the same image, and [powersync-staging.md](powersync-staging.md) is the walk-through for David's server. It says which steps have been tried and which have not; the reverse proxy's rule is one that has not.
  **The Docker image, and Node.** Building the image from a clean copy of the tree failed at first: Kysely needs Node 22 or later and the image was on Node 20, which reached the end of its life in April; and the tests' SQLite module had to be compiled, which the image has no tools for. The image now starts from Node 24, and the tests' local databases use Node's own SQLite, so nothing is compiled. With that, the staging guide's steps were run on this machine from the built image with the real export: the app made its tables as it started, the import ran inside the container, and all three browsers landed on `/sync` showing the family's chores within three seconds of a cold start. The live app's image changes Node version with this, which is worth a look after the next deploy.
  **Starting with no network.** The service worker now keeps what `/sync` needs: the page, the scripts it loaded, and the files of the database's worker, which are listed when the app is built. The page asks for all of it as soon as the worker is in charge, so one visit is enough. Opened at the app's home address with the network off, Chromium and Firefox are sent on to `/sync`, show the signed-in kid and the day's chores, take a checkoff, and send it when the network returns. The sync service's path and the server's routes are never answered from the cache.
  **What Playwright's WebKit still cannot say.** It cannot load any page while offline: it stops with an internal error before the service worker is asked, as it did in the spike, so that test is skipped on WebKit and says why. And it has no private file system in a throwaway profile, so everything WebKit did here was on IndexedDB; Safari on an iPad will normally use the file system. Both are for real devices.
  **Left in the slice.** The phone, which needs a native build with a new SQLite library and so a build installed by hand. David's own look, on his devices. And revising the later phases from all this.

- **2026-10-13 — Sessions, the write rules, the upload route and the device side of the data layer are built, and the whole path runs through the real sync service.**
  This is most of the slice below the screen. What it took, in the order it was built:
  **Strict null checks are on, for the whole repository.** The server code needs them. Kysely's types only work with them, and without them a result that is either a success or a failure cannot be told apart by its `ok`, which the existing code had been working around with casts. Turning them on raised 108 errors in 36 existing files. Every fix was to a type: an empty array or a `null` that is given a value later now says what it will hold, and a value the code already used as present is asserted to be. No behavior changed, and it is its own commit.
  **The server has a Postgres connection and sessions of its own.** `lib/server/db.ts` is the one connection, through Kysely, typed by `db/types.ts`; a contract test holds those hand-written types to the schema the migrations produce. With `DATABASE_URL` set the server applies pending migrations as it starts; without it nothing here runs. A session is a random token on the device and its hash in `auth_sessions`, and is active, draining or ended. It lasts 180 days from its last use; Instant's tokens never expired. `POST /api/auth/sessions` signs in the shared kid session or a member after their PIN, behind the existing rate limit, and PIN hashing moved out of the Instant module so that it no longer loads Instant.
  **The write rules are one module, and the upload route applies them.** `packages/data/src/policy` lists, per table, its key, the columns a device may send, and who may insert, change and delete. The route checks a transaction's shape against those lists before any statement exists, locks each row, and judges each write by the row as Postgres holds it. It answers a refusal with 200, records it, and writes it to `write_refusals`. Tests cover each rule for a parent, two kids and the shared kid session, and against a real Postgres: an upload that lies about being new, a delete followed by a re-creation, two claims for one chore, a retry after a lost answer with another device's write in between, and writes the database itself refuses.
  **Three things the building changed.** *What names an upload.* The record that makes a retry safe was keyed on the device database's id and PowerSync's number for the transaction. Emptying a database starts that numbering again, so a later transaction could have been answered from the record and never applied. A mutation now names its own transaction with a random id. *What happens to a database nobody is using.* It is emptied in place, not deleted as a file: with ids of their own, transactions no longer depend on the file, and browsers offer no clean way to delete one. *One rule is looser.* A completion that has been unchecked can be taken by another kid for themselves. Under the Instant rules it could not, which left an up-for-grabs chore stuck with whoever had touched it first. This is a change in what a kid can do, small and in their favor, and David has not been asked about it yet.
  **History joined the slice.** Completing a chore writes a history entry in the same transaction, so the real mutation needed somewhere to put one. `history_events` and `history_event_members` are in the schema, the import and the verification: 2,477 events and 1,007 affected rows from the real export load and verify field by field.
  **The data layer on a device.** `packages/data/src/powersync` implements settings, units, the roster and the chore day over one person's local database. A read is typed SQL, built with Kysely and run by PowerSync inside one read transaction, so a read made of several queries sees one moment. A mutation is one local write transaction that asks the shared rules first, so a change that will be refused is refused on the spot. The chore day is the first area designed on PowerSync before Instant: over Instant it is not implemented, and the chore screens there still reach the database directly.
  **One database per person, built and tested.** `packages/data/src/session/manager.ts` does what [the plan describes](#one-database-per-person): a database per principal, the one the device rests on kept between visits, a signed-out person's unsent changes sent in the background as that person, and changes whose session has ended kept and shown until their person signs in again. What differs between the web, the phone and a test sits behind a small platform interface. Eighteen tests use real PowerSync databases and the app's real routes, and cut the device off from the server to make each case.
  **The whole path, with nothing stood in for.** `npm run test:sync:live` starts a throwaway Postgres and the PowerSync service in Docker and runs real devices against them through the real routes. A device is sent the family's data without the PIN hash; a PIN set on the server shows as set on the device; a completion crosses from one device to another; one made offline arrives when the device returns; of two kids claiming one chore offline, the second is told on their own device and nobody else's; and a parent's offline changes on a shared device go up as the parent after they are signed out. The token the app signs is accepted by the service, which until now only the spike's signing code had been.
  **Not built yet.** Nothing in a browser or on a phone: the web provider, storage chosen per browser, the sync badge, the list of refusals, the chore-day screen, and two tabs. No live test of two uploads racing for one row; PGlite cannot run two transactions at once, and the live stack can. The suite is 1,304 passing, and the live test passes on this machine.

- **2026-10-13 — Three answers from David.**
  **The default envelope stays a device write.** The revision had moved choosing it to the server, which would have made it need a connection. David wants it to work offline as it does now. It does, and more simply than before: the choice becomes one column on the member in place of a flag on every envelope, so there is no "exactly one default" for anyone to enforce. The money rule now takes nothing from a person at all; what is server-only is the ledger, balances, and creating and archiving envelopes.
  **The 46 completions with no chore are left out**, as proposed. They carry no chore at all, not even an id: the link was held on the chore's side and went with it. What each does carry is a due day, a time, and who. 44 are recorded against David and 2 against nobody; none is a child's, none had allowance awarded, and all were due between 25 February and 8 April 2026. 14 were checked off and then unchecked. Of the 32 marked done, the history log names the chore for 15, by a history entry written for the same person and due day within two minutes, 9 of them in the same second. Every one of those chores has since been deleted, and their names read like chores made while the countdown was being tried out. The names themselves are the family's own and are not written here. The file they are kept in stays beside the import's report.
  **One address, not two.** The plan asked for a hostname for the PowerSync service. Budgeter, David's other app, serves PowerSync from a path on the app's own address, and that is better here too: no second hostname or certificate, and no cross-origin rules. The service is reached at `/powersync/`. Only staging needs a new hostname, for the app itself.

- **2026-10-12 — Postgres and PowerSync run from the repository's own compose file, and a device was sent the real data through them.**
  `docker-compose.yml` gains two services behind a profile, so `docker compose up` does what it did and `docker compose --profile powersync up` adds Postgres 17 and the PowerSync service. Postgres is on a network private to the project, where only PowerSync and, later, the app can reach it; the compose file's own network is the reverse proxy's, shared with whatever else is on it. Neither service has a fixed container name, so a second copy of the project can run beside the first for staging. Postgres runs with logical replication and with the cap on what a stalled replication slot may hold back.
  `db/init/10-powersync.sh` runs once, when Postgres first starts: it makes PowerSync's own database and the one role PowerSync uses, which can replicate and read and change nothing. A second migration creates the `powersync` publication, so what is published lives with the schema and a later migration that adds a synced table adds it there. `powersync/service.yaml` and `powersync/sync-config.yaml` are the service's configuration and the `family` stream for the six tables, every column named. `scripts/powersync/setup-env.mjs` prints the secrets a deployment needs — two database passwords and the signing key in its two halves — and writes nothing.
  **Run locally, on the real export.** The service started before any table existed, logged once that the publication was missing, and began replicating by itself when the migrations had run. A scripted device, given a token signed with the generated key, held all 484 rows 170 ms after connecting. The PIN hash was not among what it received.
  **A generated column does not follow a change.** This is the finding that mattered. `has_pin` was a generated column, as the plan said and as the first spike pass reported working. It arrived correctly with the first sync. When a PIN was then set in Postgres the device never heard, and the row it held went to `has_pin` unknown: Postgres leaves generated columns out of what it sends a replica when a row changes, so only the first copy carries them. The spike had looked at the first copy and no further. `has_pin` is now an ordinary column that a trigger keeps true to the hash on every insert and update; the same change then reached the device in 27 ms, both ways. No generated column may be synced, and the schema rules now say so.
  **The two types not seen before.** A `time` reaches a device as `HH:MM:SS.mmm`, so the data layer trims it to the `HH:MM` the app uses. An array of days reaches it as a JSON array of `YYYY-MM-DD`, which SQLite's `json_each` reads. Both stay.
  **A test holds the two halves together.** `test/contracts/sync-config.contract.node.test.ts` runs every query in the sync configuration against the migrated schema, requires each to name its columns and yield an `id`, refuses any that mentions the PIN hash, and requires the tables the streams read to be exactly the tables published.
  Not done here: the app container does not yet apply migrations on start or connect to Postgres; that comes with sessions, next. Nothing has run on David's server, and the reverse proxy's part is his. The suite is 1,143 passing.

- **2026-10-12 — The slice's first tables exist, and the family's real data loads into them and verifies.**
  `db/migrations/0001_family_and_chores.sql` creates six tables: settings, unit definitions, family members, chores, who each chore is assigned to, and completions. `db/migrate.mjs` applies migrations in order, each once, each in a transaction with the row that records it, under an advisory lock. `scripts/migrate/mapping.mjs` says how each Instant entity becomes rows, `import.mjs` loads them in one transaction, and `verify.mjs` checks the result against the export.
  **What the design changed, table by table.** A setting's name is its key. A chore's start is a day, and so is a member's allowance start; both were stored as the instant that day begins in UTC. A chore's excluded days are an array of days. A member's PIN hash stays on the server beside `has_pin`, which is what devices are sent.
  *When in the day a chore is due* was held three ways at once: a mode, a bucket, and a configuration object, under several generations of names, which the app resolved on every read. It is resolved once, at import, into a mode and the few columns that mode uses, with checks that a column belonging to another mode is empty. A chore due after another chore refers to it by a real foreign key.
  *Who a chore is assigned to* was one link, and the order of its rotation a separate entity. On the live data every rotation is exactly its chore's assignees, in an order, so they are one table with a position. (Since December 22, 2026 they are one ordered list on each version of the chore, in `chore_versions`: [edits from a date](chore-walkthroughs/large-families/implementation-plan.md#5-edits-from-a-date).)
  *A completion* had a `completed` flag beside the time it was completed. Not one of the 357 has the flag without the time or the time without the flag, so the flag is gone: a completion is done when it has a time, marked not done when it says so, and otherwise cleared, and a check keeps the first two apart. One completion per chore, person and day is a constraint; the data already obeys it.
  Nine chore attributes the schema declared were never stored and are not carried, nor is `chores.done`, which is written false at creation and never read.
  **The import on the real export.** 5 settings, 1 unit, 10 members, 40 chores, 117 assignments and 311 completions loaded. The 46 completions with no chore were held back to a file with the reason, as proposed below, and nothing else was. The only conversion that changed how a value is held was the theme's bare word becoming JSON. Nothing stored went unmapped: the mapping reports any attribute it was never told about, so one added later cannot be lost by oversight.
  **The verification shares no code with the mapping.** It works out what to expect from the export's raw files: every row field by field, who is assigned to each chore and in what rotation order, each completion's chore and person, and how many chores each person has done. For timing it asks the app's own resolver in `shared-core` whether it reads the same rule from the new columns as from the old attributes; for all 40 chores it does. All fourteen checks passed on the real data. Nine tests alter a good import, one way each, and assert that the matching check fails, since a check that cannot fail shows nothing.
  **Two types in the data layer changed to match.** A member's `allowanceStartDate` is now a day and `allowancePayoutDelayDays` a number that is zero when unset. No converted screen reads either yet.
  **Not yet seen on a device.** The schema uses two Postgres types the spike did not sync: `time`, for times of day, and an array of days. PowerSync documents both as reaching a device as text; that is to be seen when the stream is built, and either is easy to change before anything depends on it.
  Tests: 23 for the migration, import and verification, against PGlite, on invented data. The suite is 1,132 passing. The import ran against a throwaway database in the spike's local Postgres, which was dropped afterwards. `pg` is a new dependency and `@electric-sql/pglite` a new development one.

- **2026-10-12 — The plan revised after a review: a database for each person, every upload recorded once, money written only by the server, and one slice built end to end before more screens move.**
  David had a second reviewer read this plan, the spike and the first data-layer code. It found three faults in the settings adapter, and a number of statements here that were inferences written as fact. The adapter was fixed the same day, with a test reproducing each fault: it now knows when a setting is absent as well as where it is, follows what live reads show, runs one name's saves in order, and saves an unset setting while offline. Each of the statements was put to an experiment on the spike before this revision was written. The scripts are `spike/service/client/spike-review.mjs`, `spike/service/client/upload.mjs` and `spike/web/review.mjs` on the spike branch.
  **A database for each person works, and removes the problem instead of managing it.** A kid's own database filled in about a tenth of a second on Node. It held no parent-only row, only that kid's thread, and nothing of a write the parent had not yet sent. The kid's write uploaded as the kid. The parent's database, reopened in the background, uploaded the parent's write as the parent and was then deleted. In a browser, two tabs signed in as two different people, each with its own database, stayed apart in all three engines: the kid's tab saw one thread and no parent-only rows, the parent's saw both threads, and a write a kid may not make was refused from the kid's tab and accepted from the parent's.
  **Tabs on one database share it without the server.** A write in one tab appeared in the other with the network off, in Chromium, Firefox and WebKit, on both storage modes. The first pass had only shown two tabs agreeing while online, which the server alone would explain.
  **The first fill is quick.** About 3,800 rows, which is everything a device would hold, took 150–220 ms on Node. In a browser on the private file system it took 230 ms in Chromium, 260 in WebKit and 725 in Firefox; on IndexedDB, 456, 1,962 and 511.
  **Judging an upload by what the device calls it is a hole.** The first pass's upload route checked a `PUT` as a new row and applied it as insert-or-update, so a kid could overwrite another kid's completion by sending its id as though it were new. Rewritten to lock the row, look at what Postgres holds and judge an existing row as an update, the route refused that write, and refused a delete followed by a re-creation, and the device put its copy back within a quarter of a second.
  **Two kids claiming the same chore offline.** Both built the same id. The first upload was accepted. The second was refused as a change to someone else's completion, and that device showed the first kid's claim 173 ms later.
  **A retry after a lost answer undoes newer work, unless uploads are recorded.** A kid's write committed and its answer was dropped; a parent then corrected the row; the device retried. With nothing recorded, the retry replaced the parent's correction. With each transaction recorded under the device database's id and the transaction's number, in the same Postgres transaction as its writes, the retry was answered from the record and the correction stood.
  **Starting with no network is unproven on WebKit.** The first pass reported it working. Its test could pass on the page left over from before the network was cut. Rerun with a browser process started offline, Chromium and Firefox start. Playwright's WebKit fails to load the page at all, with the app's present service worker and with one that also caches PowerSync's files. Whether Safari itself does better is a question for a real iPad.
  **What the earlier entries overstate.** The in-memory storage mode does not keep data across a restart, and was never going to. Playwright's current engines say nothing about the oldest browsers the app supports, which remain untried. A one-page app with this app's build settings is not this app with its sign-in, its service worker, its Docker image and its reverse proxy. The query comparison ran on generated data, counted rows without comparing fields, and set one shape of single statement against one set of indexes; it supports flat queries as a starting point and nothing wider. The WebSocket finding comes from Playwright's WebKit on one machine and stays provisional until Safari has been tried through the real proxy. And "switching principal works without clearing the device" described a design this revision drops.
  **What changes in the plan.** [One database per person](#one-database-per-person) replaces the split between an interface session and a sync session. [The upload route](#writes-the-upload-endpoint) judges a write by the server's state under a lock, accepts only listed tables and columns, and records every transaction once; "every operation is idempotent" is gone. [Refusals](#refusals) are kept where the person can see them, not only shown in a toast. [Money is written only by the server](#money-is-written-only-by-the-server), which David approved; it touches four places that write money from a device today, not the one first reported to him. [The cutover](#the-cutover-protocol) gains a protocol for clients that are stale, offline or holding unsent writes, and a client learns its backend from the server when it starts, not from a value compiled into the build. And the seam between the two implementations is now said to go at cleanup, with the Instant code.
  Corrections of fact: where shared workers are off, one tab syncs at a time, not each for itself. A phone starts from cached configuration, so relaunching it does not change its backend. The two permission contract suites pin the text of the rules and do not test their behavior. `numeric` was never ruled out by how it syncs. What a delete does is chosen relationship by relationship. An advisory lock for calendar sync needs a connection of its own. Backups must leave the machine, and a stalled PowerSync must not be able to fill Postgres's disk. Self-hosting Instant is a project, not a setting.
  **The order changes too.** Converting screens is paused after the first area. Next is [one slice end to end](#phase-2--one-slice-end-to-end): settings, units, the family roster, the chore day and completing a chore, on PowerSync, on staging, on the exported data, with real sessions, the real upload route and the real rules. The data layer's API has so far been designed against one backend. The slice is where it meets the other, before a hundred more files are shaped by it. The slice is now Phase 2, so the phases after it are renumbered: what the entries below call Phases 2 to 8 are now Phases 3 to 9.
  **Two things a person will notice from the money rule.** Choosing which envelope is the default will need a connection, as every other money operation does. And a balance that disagrees with its ledger is put right by the server when a parent opens the page, not by the parent's device.
  **The census is finished.** The ten references the schema holds twice, as a link and as an attribute, were all compared, reading each link from whichever side the export keeps it on. Every one agrees: 143 rows carry both and name the same row, none disagrees, and none has only one of the two. Two of the ten have no rows at all. So each becomes one foreign-key column with nothing to reconcile.
  **One thing the slice's tables turned up.** 46 of the 357 chore completions belong to no chore, and two of those to no person either. All were due this year, 32 are marked done, and none has had allowance awarded; nothing can show them on a chore day, since a day is read chore by chore. They look like what was left when chores were deleted. A completion's chore will be a required column, so these cannot be loaded as they are. The proposal, for David to confirm: they are not carried into the new table, and are kept as a file beside the import, counted in its report. Every assignment has its chore and its person, every chore has someone assigned, and no chore, person and day has two completions.
  **Left.** None of this revision is built; it is a plan. Every **(you)** check stands, and a real iPad starting with no network is now the most important of them.

- **2026-10-12 — The first export and census of the live data.**
  `scripts/migrate/export.mjs` reads every entity through the Admin SDK and writes it under `.migration/exports/`, which git and Docker both ignore. It can only read: the SDK is wrapped so nothing in the file can reach a write. `scripts/migrate/census.mjs` then reports what the data holds against what the schema declares, printing counts and attribute names and never a stored value, so what follows is safe to keep here.
  **The data is small, and one table is nearly all of it.** 64,895 rows, 27 MB as JSON. Of those, 61,111 rows and 24 MB are `calendarSyncRuns`, the server's log of calendar sync attempts, which no device reads. Everything a device would hold is about 3,800 rows and 3 MB. So history, messages and task updates sync in full and the windowed stream is not needed; and the sync-run log wants a retention rule, with only recent runs carried over.
  **It is clean.** Every id is a UUID. No link points at a missing row. No unique attribute repeats a value, no setting name is stored twice, and every unit definition says whether it is money. The only attributes stored but not declared are the two already known, `calendarSyncCalendars.ctag` and `syncToken`. Eight entities hold no rows at all: `calculatedAllowancePeriods`, `calendarSyncLocks`, `countdownRuns`, `dashboardConfigs`, `deviceSessions`, `exchangeRates`, `pushDevices`, `timeOfDayDefinitions`.
  **What the schema has to handle.** Instants are almost everywhere ISO strings with milliseconds and a Z, which is the form a `timestamptz` reaches a device in. Four entities store epoch milliseconds instead (task updates, response fields and their values, grade types), and `taskSeries.plannedEndDate` holds epoch numbers beside siblings that hold ISO strings. A calendar item's start and end hold a day for an all-day event and an instant for a timed one, in the same attribute, so the schema must say which. A few timestamps use an empty string for "none". Explicit nulls are stored widely, so the app's types must allow them. Half the ledger amounts are fractional, which confirms doubles.
  One check is incomplete. The export holds each link on the side that owns it, so the comparison of a link with the plain attribute that duplicates it covered one of the ten pairs (it agreed, 5 of 5). The other nine need the lookup from the far side.
  **Instant's own backups use the same layout.** Instant backs every cloud app up nightly and keeps seven days; `npx instant-cli@latest backup download --latest` fetches one as a zip of one NDJSON file per entity, with its schema, rules and row counts ([backups](https://www.instantdb.com/docs/backups)). The export writes that same layout, so the importer will read either, and other people running the app can migrate from a backup alone. Downloading needs the CLI signed in to the Instant account, which it is not on this machine.
  **The Docker build.** Built from a clean copy of the committed tree, the production image builds and its health route answers. Two things came out of doing it. On this machine a build hung for hours at its first step because Docker's credential helper did not answer; pulling the public base image anonymously got past it. And the repository had no `.dockerignore`, so a build sends everything in the folder to Docker; a minimal one now keeps exports and agent worktrees out. Next copies `.env` into its standalone output, so a build made where a `.env` is present bakes those secrets into the image; that is left as its own task.
  **Known errors in this document, found in review the same day.** They are listed, and corrected, in the entry above.

- **2026-10-12 — Phase 1 begun: the data layer exists, and settings are the first thing on it.**
  `packages/data` is a third workspace package beside `shared-core`, wired into the TypeScript paths, the Docker install and the phone's bundle. It has one seam, `backend.ts`, through which an implementation is bound once at startup: `lib/data.ts` does it for the web and `mobile/src/lib/instant-db.js` for the phone, and screens import from `lib/data`. Its Instant implementation lives apart in `src/instant/` and is the only part that knows Instant exists. The package's own README states the rules.
  Settings came first because they are the smallest area and touch the most screens. A household setting is now read with `useSetting('householdSchedule')` and written with `saveSetting` or `clearSetting`, typed by its key; there are five. Each is defined once, as the name it is stored under and how its stored JSON becomes a value with a default, and that definition knows nothing about any database. What an implementation must supply is four functions. Thirteen files moved onto it — on the web the three settings panels, the family photo, the dashboard theme, the chore tracker, the countdown runner and two dashboard widgets; on the phone the chore list, the routine markers, the countdown runner and the settings list — and none of them names the `settings` entity any more. The one reader left is the server's shortcut service, which belongs to Phase 5.
  What the work showed. The dashboard theme is stored as the bare word `dark`, not as JSON like the other four, so the Instant implementation reads both forms and still writes the bare word; the mapping in Phase 2 must turn it into JSON. A setting is found by its name but keyed by a random id, and nothing stops two rows sharing a name: the currency panel used to create its row whenever it was opened and found none, so two devices opening Settings for the first time would each have made one. In the new schema the name is the key. The panel no longer writes on opening, since USD is the default until the family chooses otherwise. Reads on the phone are held back until someone is signed in, so every read takes an `enabled` option. And a save needs the row's id, which the implementation remembers from what screens have read, so saving costs no round trip and still works offline as it did.
  **The ratchet.** `test/contracts/instant-boundary.contract.node.test.ts` keeps a list of every file that still reaches InstantDB directly: 119 today. No file may join it, and a converted file must leave it. This is the rule the plan called a lint rule, enforced from the first area instead of the last.
  Tests: a small in-memory stand-in for an Instant client, `test/utils/fake-instant.ts`, and twelve tests of the settings area against it. The suite is 1,089 passing, with the typecheck, the phone's lint, an iOS bundle and a production build. On this machine's default Node 25 every test that uses a browser environment failed, new and old alike: Node 25 has a `localStorage` of its own, an empty object when no file backs it, and it shadowed jsdom's. That was fixed the same day in `test/setup/vitest.setup.ts`, and the suite passes on Node 24 and 25.
  Two small changes in behavior, both deliberate: the currency panel no longer stores anything until a currency is toggled, and the phone's raw settings list shows each value as parsed rather than as the stored string.
  **Unit definitions followed the same day.** `useUnitDefinitions()` and `defineUnit(...)` replaced the `unitDefinitions` entity in eleven read sites and both places a unit is created, on the web and the phone. A unit's type says what the schema will: a code, a name, a symbol and whether it is money are always present, and placement, spacing and decimal places are `null` when left to the formatter. One old-data rule moved into the Instant implementation so it is applied once instead of in six components: a row that never said whether it is money is treated as the formatters treat an undefined unit, where a three-letter code is a currency. The allowance-distribution page was among the eleven; its calculation destructured the units and never used them, so only its display changed source. The currency selector and the unit form no longer take a database as a prop. The list of files still reaching Instant directly is down to 117, and the suite is 1,095 passing.
  **The family roster has its type and its read.** `FamilyMember` is one definition of a person, where the components have eight private ones between them. It names the member's place in the family `sortOrder`, because `order` is not a name a SQL column should have, and it carries `hasPin` instead of the PIN's hash, which no screen is handed any more. `useFamilyMembers()` returns everyone in the family's order and `useFamilyMember(id)` one of them. Seven screens read through it so far: the dashboard, the message screen, transaction history, and four dashboard widgets. One limit belongs to Instant and goes away with it: Instant hides the hash from everyone but a parent and the member themselves, so on this implementation a kid's device reads `hasPin` as false for other people; sign-in already asks the server instead. The suite is 1,101 passing.
  **Left in this area:** the other screens that read the roster — about twenty read it plain, and more read it with each member's envelopes, which waits for finance; the signed-in member in `AuthProvider`, which moves with the session module; and creating, editing, reordering and removing members in `FamilyMembersList`. Nothing here has been seen in a browser or on a device.

- **2026-10-12 — Spike, second pass: reads are flat queries assembled in memory, written with Kysely; the test tooling is chosen.**
  **S5, the query layer.** The day's chores — 80 chores, each with its assignees and that day's completions, out of 43,800 completions, which is two years for a family of eight — was written six ways: in plain SQL, Kysely and Drizzle, each as flat queries assembled in memory and as one statement that joins and aggregates. All six returned the same result. The library made no measurable difference; the shape made all of it. On the Node SDK the flat form took 0.3–0.7 ms and the single statement 23 ms. In a browser, on PowerSync's WebAssembly SQLite, flat took 1–7 ms in every engine and storage mode, and the single statement 28–57 ms, with one outlier of 244 ms in Firefox on the private file system. Dropping the index on the day column took the flat read from 0.3 ms to 13 ms. A local write took 0.2 ms on Node and 2–11 ms in a browser, and all three libraries queued the identical upload.
  So the data layer's reads are **flat, indexed queries, assembled by pure functions**, and the choice of library is about maintenance. Kysely stays: it takes its types from PowerSync's own client schema, so the device has one schema definition, and the same builder is used on the server. Drizzle's advantage is its relational query, which is the slow shape; without it, it would add a second schema definition for nothing.
  One number for the browser choice: in WebKit the private file system was faster than IndexedDB at everything — 3 ms against 7 for the read, 2 against 11 for a write — which supports making it the default there.
  This was run on generated data sized generously, not on an export of the family's data as the plan said, because the export belongs to Phase 2 and nothing here depended on the real values. It has not been timed on a phone.
  **S8, test tooling.** On the device side, PowerSync's Node SDK opened without ever connecting is a complete test database: open, write, read back the upload queue and close took about 80 ms, and the queue shows exactly what a mutation would upload — a transaction's writes grouped together, a `PATCH` carrying only what changed. On the server side, PGlite behind its socket server is reached with the ordinary `pg` driver and Kysely, starts in 0.7 s, and handled everything the schema uses: a generated column, a `CHECK`, a composite key, a deferred foreign key, `FOR UPDATE`, an advisory lock, an upsert. It is a single connection, so two transactions racing for one row cannot be tested in it; those suites, and the end-to-end tests, run against the real Postgres in a compose profile.

- **2026-10-12 — Spike, first pass: the service, the sync rules and all three browser engines behave. Four things in the plan change.**
  What was run. PowerSync service 1.26.1 against Postgres 17, with its own storage in a second database on the same server. Scripted clients on the Node SDK playing a kid's device, a parent's device and a shared device. A minimal Next 16.4 app with this app's build settings — standalone output, Turbopack — and web SDK 2.4.2, driven by Playwright in Chromium, Firefox 146 and WebKit 26, each in a throwaway and a persistent profile, with each storage mode, against both the dev server and the standalone production build. The code is on branch `spike/powersync`, under `spike/`. Everything ran on one machine, so every latency below is without a network; Playwright's WebKit is not Safari on an iPad; and the web app was a minimal page, not this app.
  **S3, the service: as planned.** One Postgres for both databases works. A token signed with our own RSA key, its public half given to the service inline, is accepted. `auth.parameter('type')` and `auth.parameter('family_member_id')` filter as intended: a kid's device received no parent-only rows and only its own thread; a parent's received everything. Membership through `INNER JOIN` works, and so does a join table with a composite key whose `id` the stream builds as `chore_id || '.' || family_member_id` — in both directions. A generated `has_pin` column syncs and the hash beside it does not. On the device a boolean is 0 or 1, a `date` is `2026-10-01`, `jsonb` is text that `json_extract` reads, and a `timestamptz` is `2026-03-04T05:06:07.000Z` once the configuration sets `timestamp_max_precision: milliseconds`. Without that setting it carries six fractional digits, which is not what `toISOString()` produces.
  **S4, latency: the default upload throttle is the whole delay.** A local write takes 1–3 ms. With defaults, another device saw it after a median of 870 ms, almost all of it the SDK's one-second upload throttle. With `crudUploadThrottleMs: 50` the median was 43 ms. A change made directly in Postgres reached a device in about 30 ms. Five writes queued offline reached the other device 71 ms after the Node client reconnected; in a browser the same took four to five seconds, which is the SDK's wait before it retries a dropped connection.
  **S7, refusal: as planned.** A `PATCH` carries exactly the changed columns, which the kid-safe rules depend on. A write the server refused, answered as success, showed locally at once and reverted 74 ms later; Postgres never changed. A table option, `trackMetadata`, lets a write carry a label through to the upload, which is a way to record which principal made it.
  **S6, switching principal: the plan's rule was not enough.** Changing the token without clearing the database works — a kid's thread was replaced by another kid's in 35 ms and nothing else was re-downloaded. But a device that switched as soon as its upload queue was empty **stopped applying downloads entirely**: it was still waiting for confirmation of its last upload, which the service issues per user, and under the new user it never came. Parent-only rows stayed and later server changes did not arrive, until the device made another upload. Waiting until a sync had completed after the last upload, then switching, worked every time (about 40 ms). Clearing the device and syncing again as the new principal also works.
  **S1, the web SDK: works in all three engines, with two findings for Safari.** Under Turbopack in development and in the standalone production build, every storage mode opened, synced, wrote through to Postgres, shared its database with a second tab, queued a write offline and uploaded it on return, and kept its data across a reload and a full browser restart — in Chromium, Firefox and WebKit. Starting the app with no network worked in all three, even with today's service worker unchanged. The two findings: in a throwaway WebKit profile, which is the nearest thing to a private window, the browser's private file system is unusable and that storage mode fails to open, so the fallback to IndexedDB is needed and works. And over HTTP streaming, WebKit's first sync took **twenty seconds** — the stream's first bytes were held until the service's next keep-alive — while later changes arrived in about 10 ms. Over WebSocket WebKit's first sync took 50–100 ms, the same as the others. On an iPad every return to the app is a reconnection, so this would have been felt constantly.
  Two smaller things. The web SDK's README shows constructor options that no longer exist; the working form is a plain `database: { dbFilename, vfs, worker }`. And React's development double-run of effects opened the database twice, so it must be opened once at module level.
  **What changes in the plan.** The web client connects by WebSocket. A device may change its syncing session only once it has caught up, not merely emptied its queue. The sync configuration sets millisecond timestamps. The upload throttle is lowered. Each is written into its section below.
  **Not done in this pass.** S2, the phone, which needs a build installed. S5 and S8, which the entry above covers. And every **(you)** check: the real iPad and iPhone, whether Safari itself shows the twenty-second delay, and the eight-day storage test.

- **2026-10-12 — Plan revised before any work began: no compatibility layer.**
  The first version of this plan kept the app's Instant-shaped queries and `transact` calls and put a compatibility layer underneath them, on the grounds that it made the job much smaller. David rejected that: the finished app is to read as though it had been written for PowerSync from the start, with nothing left in an Instant shape because it used to be Instant's. The plan now rebuilds the data access natively — a relational schema designed as one, SQL reads, SQL writes, the server on database transactions — and the only adapter code ever written faces Instant and is deleted at the end.
  The same revision removed the plan's references to a wall tablet. There is not one; the claim came from other documents.

---

## Why, and by when

Instant's team has joined OpenAI and Instant Cloud is closing. New signups are shut, **cloud apps stop on 31 August 2027**, and backups stay downloadable until 31 August 2028 ([announcement](https://www.instantdb.com/essays/instant_team_joins_openai)). `.env` points at the family's live Instant Cloud app, so the deadline applies to this deployment.

The replacement is self-hosted **PowerSync** in front of ordinary **Postgres**. Postgres becomes the database; each device keeps a local SQLite copy; PowerSync streams Postgres changes down to devices, and devices send their writes up through an endpoint in this app.

**The fallback, and the date it triggers.** Instant can be self-hosted, both clients already accept a custom API and WebSocket address, and Instant publishes a [migration guide](https://www.instantdb.com/docs/self-hosting/migrate). It is a small project of its own, not a setting: Instant's server and its database have to be deployed and backed up, a backup of the cloud app restored into them, new credentials issued, every phone's configuration changed, and the whole thing tried before it is relied on. If the cutover rehearsal ([Phase 8](#phase-8--rehearsal-and-cutover)) has not passed by **31 May 2027**, that project starts then. Three months is room enough for it, so the August deadline cannot be missed, and this plan is then finished without the deadline hanging over the work. The rehearsal itself runs against a self-hosted Instant, so most of the fallback will already have been done once. (Planned before InstantDB was closed to further work on December 27, 2026: ask David before starting it.)

## Decisions

Settled with David on 11–12 October 2026.

1. **PowerSync, self-hosted, with Postgres.** The server component is the PowerSync Open Edition; the client libraries are Apache-2.0.
2. **Ahead of the unfinished product work.** Scope 7 comes before Scopes 4–6.
3. **Other people run this app.** The repository has forks, so the export and import are a documented, supported script. Both backends are not supported long-term: after cutover Instant is removed.
4. **Offline scope stays as it is.** Money mutations, sending messages and parent PIN elevation stay online-only. Making them work offline is a separate piece of design.
5. **One switch.** Nearly every entity links to `familyMembers`, so the data cannot live half in one backend and half in the other. Cutover is a short read-only window, a final import, and a change of backend.
6. **One Postgres, no MongoDB.** Postgres and the PowerSync service join the existing compose file. PowerSync keeps its own bookkeeping in a second database on the same server.
7. **Built for PowerSync, not adapted to it.** The finished app reads as though it had been written for PowerSync and Postgres from the start. There is no compatibility layer, and nothing keeps a shape only because Instant gave it that shape. [What that means here](#the-finished-app) is spelled out below.

Made in this plan, and open to revision as the work shows:

8. **One data layer, shared by the web and the phone.** Each feature area has typed queries and mutations in a shared package. Screens call those; they contain no SQL and no query objects.
9. **Typed SQL, with Kysely, on the device and on the server.** PowerSync is SQL-first and has an official driver for it. The spike compared it with Drizzle and with plain SQL strings and found no difference in speed. Kysely is chosen because it takes its types from PowerSync's own client schema and is the same builder on both sides. Drizzle would also work; this is a preference for one tool, not a measured result.
10. **SQL migrations are the source of truth for the schema.** There is no schema file in application code that the database is derived from.
11. **The scaffolding faces Instant, and is thrown away.** To keep `main` shippable, the data layer is first implemented over Instant, then natively over PowerSync. The Instant implementation is deleted at cleanup, and the seam between the two with it. See [how the app gets there](#how-the-app-gets-there).
12. **The app owns its sessions.** Instant's tokens are replaced by session tokens this server issues and can revoke, plus short-lived signed tokens for PowerSync.
13. **The write rules are one file, shared.** The same rule code runs on the device, for an immediate answer, and on the server, where it is authoritative. Anything not listed is denied.
14. **Both backends live in `main`** until cutover, rather than on a long-lived branch. Which one a client uses is what the server tells it when it starts, not something compiled into the build.

Added after the review of 12 October 2026. David approved the direction, and decision 18 in particular. The detail of the others is this plan's, and [the slice](#phase-2--one-slice-end-to-end) either proves it or changes it.

15. **One local database per person.** A device keeps a separate database for each person signed in on it. A write waits in the database of the person who made it and is uploaded under that person's own session. See [one database per person](#one-database-per-person).
16. **The server decides what an upload is.** An uploaded write is judged against the row as Postgres holds it, under a lock, never by what the device called it. Every uploaded transaction is recorded once, so a retry is answered from the record instead of being applied again. See [the upload endpoint](#writes-the-upload-endpoint).
17. **First claim wins.** When two devices create the same up-for-grabs completion offline, the first to reach the server holds it and the second is refused.
18. **Money is written only by the server.** Ledger rows, balances, and creating and archiving an envelope go through the finance routes and nowhere else. An envelope's name, description and goal, and which envelope is a member's default, stay ordinary device writes, so they go on working offline. This applies at cutover; the live Instant rules are not touched. See [what it changes](#money-is-written-only-by-the-server).
19. **One slice before the rest.** One feature runs on PowerSync end to end, on staging, on a copy of the real data, before more screens are converted.

**Licence.** The PowerSync service is under the Functional Source License: source-available, free to self-host and modify, not to be resold as a competing sync service, and each release becomes Apache-2.0 after two years ([licence text](https://github.com/powersync-ja/powersync-service/blob/main/LICENSE)). It runs as a container this project pulls, so the repository stays MIT. The README should say that one runtime dependency is source-available rather than open source ([Phase 9](#phase-9--cleanup)).

## What exists today

| Area | Count on `a4aed13` |
| --- | --- |
| Entities | 49 of the app's own, plus Instant's `$users`, `$files`, `$streams` |
| Attributes | 528: 330 string, 108 number, 38 JSON, 36 boolean, 16 date |
| Links | 54 between app entities: 49 with a "one" side, 5 many-to-many; 13 cascade on delete |
| Unique attributes | 17 |
| Client reads | 64 `useQuery` and 6 `queryOnce` on the web; 32 `useQuery` on the phone |
| Client writes | 161 `transact` call sites in 45 web and shared files; 35 in 13 phone files |
| Server reads and writes | 26 admin queries; 6 library files write through the Admin SDK; 13 files call `getInstantAdminDb` |
| Imports of `@instantdb/*` | 34 component files, 13 in `lib/`, 15 in `mobile/`, 5 scripts, 1 in `app/`. They import `id` (53 times), `tx` (41) and `init` (4) |
| Permission rules | 55 blocks in `instant.perms.ts`; 40 are pure role checks |
| Auth | 6 token routes; the helpers that authenticate a request by verifying an Instant token are used in 6 files |
| Presence | One room, `messageThreads`, used by the web and phone message screens |
| Tests | 153 files, 1,074 tests. 17 files mock `@/lib/db`, 10 mock `@/lib/instant-admin`, 2 contract suites and 1 live suite test the permission rules |

Three things in that inventory shape the plan.

**The same data is fetched over and over.** Nearly every query fetches whole collections with their relations, and the same few graphs recur: chores with their assignees, assignments or completions are queried in nineteen separate places across the web and the phone, thirteen of them dashboard widgets. A shared data layer replaces that repetition with a handful of named reads per area.

**The server already holds the invariant-bearing work.** Money goes through `/api/finance/mutations`, messaging through `/api/messages/*`, calendar sync and shortcuts through their own routes. Those are untouched by the question of how devices sync, and they are where real database transactions pay off most.

**The live app does not exactly match `instant.schema.ts`.** The hosted app carries `calendarSyncCalendars.ctag` and `syncToken`, which the file does not declare ([roadmap Scope 3](../roadmap.md#scope-3--the-correctness-sweep)). The export therefore reads what is actually stored, and reports the difference, rather than trusting the file.

## The finished app

This is the definition of done for decision 7. When the work is complete:

- **The schema is a relational schema.** Tables and columns are named and typed the way a Postgres schema is, with foreign keys, composite keys and constraints doing the work that application code and workaround fields do today.
- **A read is SQL.** A screen asks the data layer for what it needs — a day's chores, one thread's messages — and gets rows shaped for that purpose, live.
- **A write is SQL in a local transaction**, wrapped in a named function: `completeChore`, `renameEnvelope`. There are no operation lists, no `link` and `unlink`.
- **The server uses database transactions and constraints** for money, messaging and sync bookkeeping.
- **Identity is the app's own.** There is no object pretending to be an Instant user.
- **Nothing from Instant is in the repository**: not its packages, its schema and permission files, its vocabulary, nor an API imitating it.

What is *not* required: that every domain concept be remodelled. A chore still has assignees; a task series still has tasks. The test for any shape is whether someone designing this app on Postgres today would choose it — not whether it is different from before.

## Target architecture

```
  web (Next.js client)            phone (Expo)
  ┌───────────────────┐           ┌───────────────────┐
  │ components        │           │ screens           │
  ├───────────────────┴───────────┴───────────────────┤
  │ data layer (packages/data) — shared               │
  │   queries · mutations · write rules · session     │
  ├───────────────────┬───────────┬───────────────────┤
  │ PowerSync web SDK │           │ PowerSync RN SDK  │
  │ SQLite (WASM)     │           │ SQLite (op-sqlite)│
  └───┬───────────▲───┘           └───┬───────────▲───┘
      │ writes    │ changes           │           │
      ▼           │                   ▼           │
  ┌───────────────┴───────────────────────────────┴───┐
  │ Next.js server                    PowerSync service│
  │  POST /api/sync/upload  ── write rules             │
  │  GET  /api/sync/token   ── signs a short token     │
  │  finance, messaging, calendar sync, files …        │
  └───────────────┬───────────────────────▲────────────┘
                  ▼                       │ logical replication
              ┌───────────────────────────┴──┐
              │ Postgres                     │
              └──────────────────────────────┘
```

A write on a device lands in local SQLite at once, and every live query on that device updates. PowerSync's upload queue then posts it to `/api/sync/upload`, which checks the write rules and applies it to Postgres. PowerSync reads Postgres's replication log and streams the change to every other connected device.

## The schema

The schema is designed, not transliterated. [Appendix A](#appendix-a--what-has-to-be-carried) lists what has to be carried. The tables the slice needs are designed first, in [Phase 2](#phase-2--one-slice-end-to-end), and the rest in [Phase 3](#phase-3--the-schema-and-the-data). Both rest on the census of live data, because several type decisions depend on what is really stored.

### Design rules

- **Names** are `snake_case`, tables plural: `chore_completions.date_due`. Unquoted lower-case identifiers are also what PowerSync's sync queries handle without ceremony ([case sensitivity](https://docs.powersync.com/sync/advanced/case-sensitivity)).
- **Ids** are `uuid`, generated on the device, as PowerSync recommends for rows a client creates ([client id](https://docs.powersync.com/sync/advanced/client-id)).
- **An instant is `timestamptz`; a calendar day is `date`.** Today 87 attributes hold dates as strings, 13 as epoch numbers and 16 use Instant's date type. With `edition: 3` in the sync configuration PowerSync sends timestamps to devices as ISO 8601 text ([compatibility](https://docs.powersync.com/sync/advanced/compatibility)), so the rule end to end is: `timestamptz` in Postgres, ISO 8601 text on the device, an ISO string in the app's types.
- **A boolean is `boolean`, a count or position `integer`.** Devices receive booleans as 0 and 1; the data layer's row mappers turn them back.
- **Money stays `double precision`.** Four ledger rows hold sub-cent amounts, and the roadmap [decided against](../roadmap.md#decided-against) scaled-integer money for this deployment because coercing them would rewrite a real event. That decision is the whole reason. `numeric` would be exact, and it reaches a device as text ([type mapping](https://docs.powersync.com/sync/types)), which the app could parse. Moving to it is a change for later, with its own conversion and David's approval, not something this migration slips in.
- **`jsonb` is for documents.** A JSON attribute stays JSON when it is a self-contained value read and written whole — an event's alarms, a widget's settings. It becomes columns or a table when the app reaches inside it or it models a relation. Several attributes typed as JSON today are plain scalars (`chores.canCompleteInAdvance`, `chores.difficultyRating`) and become ordinary columns.
- **Relations are foreign keys, and what a delete does is decided relationship by relationship.** `ON DELETE CASCADE` where a child means nothing without its parent: the 13 cascade links, and the join tables. `RESTRICT` where the child is a record that must not vanish: nothing the ledger points at can be deleted from under it, which is why an envelope is archived and never deleted. `SET NULL` only where the reference is optional and the row still makes sense without it. The mapping file records the choice for each relation; there is no default.
- **Constraints say what the code currently has to remember**: `NOT NULL`, `UNIQUE`, and `CHECK` on status columns.
- **No generated column is synced.** Postgres leaves generated columns out of what it sends PowerSync when a row changes, so a device would be sent one once and never see it change. A value derived from other columns that devices need is an ordinary column kept by a trigger.

### What is designed out

These exist only because of how Instant works, and do not survive.

- **Key strings standing in for composite uniqueness.** `routineMarkerStatuses.key` is `date:markerKey` stored beside `date` and `markerKey`; `messageThreadMembers.membershipKey`, `messageReactions.reactionKey` and `messageAcknowledgements.ackKey` are the same idea. They become composite primary keys.
- **Columns kept only to search or sort on.** A thread's `titleNormalized` and `searchText`, written for a search Instant could not do without them and never read; and each thread member's `sortTimestamp`, a copy of when the thread last had a message. SQL lower-cases, searches and joins for itself. Each of the 17 unique attributes is reviewed: a real natural key (`unitDefinitions.code`, `contentCategories.slug`) or an idempotency key (`allowanceTransactions.distributionKey`) stays.
- **An id stored twice.** Ten relations are held both as a link and as a plain attribute carrying the same id (`messages.threadId` beside the `thread` link). Each becomes one foreign-key column.
- **Many-to-many links** become join tables with a composite primary key: who a calendar item pertains to, a calendar item's tags, who a history event affected. PowerSync needs a single text `id` per synced table, which the sync query builds from the two columns.
- **`choreAssignments` and `routineSteps`**, entities that exist to carry a position on a relation, become what they are: join tables with a `position` column.
- **Balances as one JSON value.** `allowanceEnvelopes.balances` maps a currency to an amount, and every money operation reaches inside it. It becomes one row per envelope and currency.
- **A setting found by name but keyed by a random id.** Nothing stops two rows sharing a name today. The name becomes the key.
- **A default flag on every envelope.** Which envelope is a member's default is a flag on each of them, and code keeps exactly one set. It becomes one column on the member.
- **`calendarSyncLocks`.** A table of lock rows, because Instant has no locks. A Postgres advisory lock replaces it: one per calendar account, held for the length of a sync run on a connection taken for that run alone, and released when the run ends, or by Postgres itself if the process dies. A sync run makes network calls, so the lock is held by the session and never inside an open transaction.
- **`$users`, `$files`, `$streams`, and the presence room.** Principals become token claims; nothing reads or writes `$files` or `$streams`.
- **Numbers kept to find a row by.** A calendar event's `year`, `month` and `dayOfMonth` repeat its start so that Instant could filter on them. A range on the start does that.
- **A flag saying which kind of value another attribute holds.** `calendarItems.isAllDay` said whether the start was a day or an instant. An all-day event has two day columns and a timed one two instant columns, and a row has one pair.
- **The same thing held twice in two forms.** An event's `recurrenceLines` wrote out again what `rrule`, `rdates` and `exdates` already held.
- **Stringly-typed dates and loosely-typed scalars**, per the rules above.

Kept deliberately:

- **Deterministic ids** for up-for-grabs completions and countdown runs. They look like an Instant workaround but are the right tool for offline-first sync: two devices that create "the same" row while offline must arrive at the same id. The id does not decide who wins; [a rule on the server](#the-write-rules) does.
- **Soft references in history.** `historyEvents.choreId`, `taskId` and the like are ids that were never links. They stay unconstrained columns, because history must keep pointing at things that have since been deleted.
- **Five attachment tables** rather than one polymorphic table, so each keeps a real foreign key to its owner. The one for content has three possible owners, a column for each, and a check that exactly one is set.

### What is added, and what is left behind

Added:

- `auth_sessions` — the app's own sessions ([identity](#identity-and-sessions)). Server only.
- `sync_uploads` — one row for every transaction a device has uploaded, with its outcome ([the upload endpoint](#writes-the-upload-endpoint)). Server only.
- `write_refusals` — every transaction the server refused: who made it, what it was, and why. Synced to the person who made it and to parents ([refusals](#refusals)).
- `installation` — one row: this installation's id, its data generation, the backend in use, whether writes are frozen, and the oldest client build allowed ([the cutover protocol](#the-cutover-protocol)). Server only, and served to clients through the configuration route.
- `client_checkins` — what each device last reported about itself. Server only.
- `family_members.has_pin` — a boolean synced in place of the PIN hash, kept true to the hash by a trigger.
- `family_members.default_envelope_id` and `envelope_balances`, in place of a flag and a JSON value on each envelope ([money](#money-is-written-only-by-the-server)).
- Nothing for the one place the app orders by Instant's built-in server timestamp (`TransactionHistoryView`): from cutover only the server writes a ledger row, so `allowance_transactions.created_at` is the server's own.

Left behind:

- The two undeclared calendar attributes, `ctag` and `syncToken`. No code reads them. This also settles the open [Scope 3](../roadmap.md#scope-3--the-correctness-sweep) item about them: they are not migrated.
- `choreManualStarts`, already removed from the code and still present in the hosted app.
- A task's prerequisites, a link that is declared, holds nothing, and that no code reads.
- `tasks.isCompleted`. A task is done when its workflow state says so; the flag was the fallback for rows from before that state existed, and the import resolves it.
- Most of `calendarSyncRuns`. The server's log of sync attempts is 61,111 of the live app's 64,895 rows and no device reads it. The last thirty days are carried, and from before that only the runs that failed or changed an event; the table gets a retention rule with the import's rewrite.

Three entities are referenced by no code at all: `calculatedAllowancePeriods`, `deviceSessions` and `timeOfDayDefinitions`. The census found no rows in any of them, so they are simply not carried.

### Tables that never reach a device

The calendar-sync tables — accounts, calendars, the log of runs, and `calendar_item_sync_state`, what the import knows about each event it brought in — with `shortcut_tokens`, `push_devices`, `auth_sessions`, `sync_uploads`, `installation` and `client_checkins`, are read and written only by the server. They are left out of the sync configuration and the replication publication. Today's rules let some principals view five of the corresponding entities — any family member `calendarSyncCalendars` and `deviceSessions`, a parent `calendarSyncAccounts` and `calendarSyncRuns`, a parent or the owner `pushDevices` — but no client code reads any of them, so this narrows access without changing behavior.

### Where the schema lives

- **Postgres**: hand-written SQL migrations in `db/migrations/`, applied by `db/migrate.mjs` when the app container starts, under an advisory lock.
- **The device**: a checked-in TypeScript client schema, first generated with PowerSync's CLI (`powersync generate schema`, which works against a self-hosted instance — [CLI](https://docs.powersync.com/tools/cli)) and then maintained with its indexes. A test fails if its columns drift from the sync configuration.
- **Indexes on the device** are declared for the columns a read filters and joins on, composite where a read filters on two together: a day's completions are found by chore and day. They are chosen from the query plans of the real reads, not by rule. PowerSync's ordinary client tables are views over JSON with basic index support; if a read proves too slow on a phone, [raw tables](https://docs.powersync.com/client-sdks/advanced/raw-tables) — real SQLite tables — are the remedy for that table.
- **The mapping**: `scripts/migrate/mapping.mjs` records, for every Instant attribute and link, the column it becomes and the conversion applied, and lists what is deliberately left behind. The import uses it, so it is also the written record of every design choice above. It reads neither a database nor `instant.schema.ts`, so it goes on working from an export or a backup after Instant has left the repository.

## The data layer

`packages/data` is one workspace package used by the web app and the phone, as `packages/shared-core` is. Its own README states its rules.

```
packages/data/src/
  backend.ts     the one seam: an implementation is bound once, at startup
  <area>/        types.ts · backend.ts · hooks.ts · mutations.ts
  instant/       the implementation over Instant — deleted at cleanup
  powersync/     the implementation over PowerSync: client schema, queries, mutations
  policy/        the write rules, shared with the server
  session/       the principal, that person's database, the connector, sync status
```

- **`types.ts`** holds the area's own types, designed against the relational schema.
- **`hooks.ts` and `mutations.ts`** are what screens import. They hold what is true on any backend — defaults, decoding, validation — and call the bound implementation.
- **`backend.ts`** is what an implementation must supply for the area: a handful of functions.
- **Screens import hooks and mutations and nothing else.** No SQL in a component, on either platform.

The seam exists so the app can run on Instant while it is rebuilt. It is scaffolding. At cleanup the Instant implementation is deleted and the seam with it: an interface with one implementation would be exactly the kind of leftover decision 7 rules out, so the hooks then call the SQL directly.

### Reads

A read is named for what a screen needs: `useChoreDay(day)`, `useThreadMessages(threadId)`, `useMemberBalances(memberId)`. Each is live — it re-runs when a table it reads changes, whether from a local write or from sync.

- **A read is typed SQL**, built with Kysely against the device's schema and handed to PowerSync to run. Kysely never runs anything itself on a device: it has no driver there, only the builder and its types.
- **Nested data** such as a chore with its assignees and completions comes, by default, from a few flat queries, each on an indexed column, combined by a pure function. On the spike's generated data that shape was far faster on PowerSync's client tables than one statement of correlated aggregates. It is the starting point, not a rule: a read that is better written as a join is written as one, decided from its query plan on the real data and its timing on a phone. A read never fetches a whole history when it wants a day: the day is in the `WHERE`, and the columns have an index.
- **One read, one moment.** A hook that combines several queries watches the tables it reads and, when any of them changes, runs all its queries inside one read transaction. It never stitches together results taken at different moments, so a screen cannot show a completion whose chore has not arrived yet.
- **Types are the app's own**, written per area: ids for references, ISO strings for instants, `YYYY-MM-DD` for days, real booleans, parsed JSON. They are designed against the relational schema. Where `shared-core` logic takes a nested chore today it takes the area's type instead. A type says "not known" where that is the truth: on Instant a kid's device cannot tell whether someone else has a PIN, so `hasPin` is `null` there, not `false`.
- **Loading.** A hook reports loading until the signed-in person's database has completed its first sync, so a new device, or a person new to a device, sees a loading state rather than an empty family.

### Writes

A mutation is a function: `completeChore({ choreId, memberId, day, markedBy })`. Inside one local write transaction it:

1. checks the shared [write rule](#the-write-rules), so a refusal is immediate;
2. checks any uniqueness the server will enforce, for the same reason;
3. writes the rows, including the dependent rows the server's foreign keys would remove on a delete, so an offline view stays consistent;
4. labels the transaction with its own name, which travels with the upload so that a refusal can say what was refused.

PowerSync uploads each local transaction as one unit and the server applies it in one Postgres transaction — all or nothing.

A mutation resolves when the write is saved on the device, not when the server has accepted it. A refusal only the server can discover — another device changed the row first, another kid claimed the chore first — arrives later. The device's copy is put right at its next sync, and the person finds what happened under [refusals](#refusals).

**A mutation checks what it is given.** The app's TypeScript is not strict and the phone's screens are JavaScript, so types alone do not protect a write. Each mutation validates its arguments at run time before it touches the database, and a test compiles the package itself under strict settings.

Money, sending a message and PIN elevation are not local writes. Their mutations call the server routes they call today, per decision 4. From cutover that covers everything that writes the ledger or a balance, or creates or archives an envelope ([money](#money-is-written-only-by-the-server)).

**Changing backend, or person.** The implementation is bound once, before anything renders. Nothing swaps it under a running screen: a change of backend is a restart ([the cutover protocol](#the-cutover-protocol)), and a change of person remounts everything below the session provider on that person's database ([one database per person](#one-database-per-person)).

### The areas

Read and write call sites on `a4aed13`, client and server together, by area. The counts are what gets consolidated, not how many functions result; the chore graph alone accounts for half of the dashboard reads.

| Area | Read sites | Write sites | Owns |
| --- | --- | --- | --- |
| Family, settings | 10 | 13 | members, settings, unit definitions |
| Chores | 12 | 38 | chores, assignments, completions, routine markers, routines, countdown runs |
| Task series | 19 | 40 | series, tasks, updates, response fields, grade types, attachments |
| Calendar | 5 | 24 | items, tags, who an item pertains to |
| Finance | 21 | 20 | envelopes, transactions, exchange rates |
| Messaging | 18 | 16 | threads, members, messages, reactions, acknowledgements |
| History | 1 | — | events and their attachments, written from other areas |
| Content | 9 | 24 | announcements, family rules, the content queue |
| Dashboards | 25 | 15 | configs, layouts, widgets; reads mostly other areas' data |
| Calendar sync | 6 | 6 | server only |

## How the app gets there

Revised on 13 October 2026, by David's decision ([log](#implementation-log)). The first plan edited every screen in place to read through a data layer written twice, over InstantDB and then over PowerSync. It was right to start that way: one area and one slice went all the way through, and what a mutation, a loading state, a change of person and a refusal mean was settled on the backend they are for. It is not how the rest is done.

**The app on PowerSync is built beside the app on InstantDB, page by page, on `main`.**

- **A page's new version lives under `app/sync/`**, in a frame of its own: the session manager, the signed-in person's local database, the header and its navigation. The middleware shows it in place of the old page, at the same address, on a deployment whose clients are on PowerSync. On any other deployment it is not reached.
- **The old screens are frozen, with no exception** since December 27, 2026. They stay unedited until they are deleted at cleanup. A fix or a feature goes into the new screen only.
- **A new screen looks and behaves as the old one does.** It is the old screen's interface over new plumbing. Where the old one held a query and a list of operations, the new one calls a read and a mutation from the data layer.
- **The data layer is written once, on PowerSync.** A new area is its types, its reads in SQL and its mutations as local transactions, with nothing between a hook and the device's database. Settings, units, the roster's read and the chore day keep the InstantDB implementation they were given before this decision, because old screens already read through them; that implementation and its seam are deleted at cleanup.
- **The server chooses per request.** Each service has a Postgres implementation beside its InstantDB one. A request made under one of the app's own sessions is served from Postgres; a route with no session to go by asks the deployment which backend its clients are on.

Staging runs the new app on a copy of the real data as it grows, so each page is used for real before it is the family's. Nothing is ever written to make PowerSync look like InstantDB, and no screen is ever asked to run on both.

## Reads: the sync configuration

PowerSync decides what reaches a device from a configuration of named streams, each a SQL query, filtered by claims in the device's token ([Sync Streams](https://docs.powersync.com/sync/streams/overview)). The configuration uses `edition: 3`, which PowerSync recommends for new Sync Streams projects, and `timestamp_max_precision: milliseconds`, so a timestamp reaches a device in exactly the form `toISOString()` writes. Today's 55 `view` rules reduce to a few streams, by who may see them and by how soon they are needed.

| Stream | Who | What | Arrives |
| --- | --- | --- | --- |
| `essentials` | every signed-in device | People, settings, units and the Nepali calendar: what every page needs. `family_members` is sent without the PIN hash | first |
| `messaging_member` | a token carrying a family member id | The threads that member belongs to, with their members, messages, attachments, reactions and acknowledgements | first |
| `messaging_parent` | a parent token | All threads and their contents, as the rules allow a parent today | first |
| `family`, `calendar` | every signed-in device | Every other table today's rules let any family principal view | second |
| `nepali_corrections_parent` | a parent token | What the server corrected in the Nepali calendar | second |
| `refusals_member` | a token carrying a family member id | That person's refused writes | second |
| `refusals_parent` | a parent token | Everyone's refused writes | second |
| `history` | every signed-in device | The history, which is most of the rows | last |

The order is each stream's `priority`, and matters in a database's first moments only. `arrivalOf` in [the device's schema](../packages/data/src/powersync/schema.ts) holds the same order, by which a page knows that what it shows is all there, and a contract test holds the two together.

A shared kid session carries no family member id and so receives no message threads, as now. Every stream lists its columns explicitly, so a server-only column cannot leak by accident.

**The PIN hash stops leaving the server.** Today a parent's device can read every member's hash and a kid's device its own. The clients only ever use it to show whether a PIN is set, so devices get `has_pin` instead and the PIN is set through a server route.

**Growth.** History and messages only ever grow, and the roadmap [decided against](../roadmap.md#decided-against) rolling them up, bounding them at read time instead. Syncing is different from reading: a table that syncs in full is stored on every device. The census settled the question for this family: everything a device would hold is about 3,800 rows and 3 MB, so history, messages and task updates sync in full. If a family's data outgrows that, those tables move to a stream bucketed by month that a device subscribes to as it scrolls back; PowerSync's stream parameters only support equality, so the bucket is a column, not a date range ([syncing by time](https://docs.powersync.com/sync/advanced/sync-data-by-time)).

## Writes: the upload endpoint

`POST /api/sync/upload` receives one uploaded transaction: the id its mutation gave it, the mutation's name, the data generation the device's database belongs to, and a list of operations, each a table, a row id, and `PUT` (a new row with its columns), `PATCH` (only the columns that changed) or `DELETE` ([PowerSync's write model](https://docs.powersync.com/handling-writes/writing-client-changes)).

What a device calls an operation is a hint and nothing more. A device can be modified, and an honest one can be out of date: the row it thinks it is creating may exist, and the row it is editing may be gone. So the route trusts none of it.

For each transaction the route:

1. **Authenticates the session** and resolves the principal — parent or kid, and which family member. A session that has ended is answered `401` and nothing is applied; [the device keeps the writes](#one-database-per-person).
2. **Checks the shape before any SQL exists.** The table must be one a device may write, the operation one of the three, every column one a device may write on that table, and every value of that column's type. These come from a fixed list in the policy, never from the request, so no table or column name sent by a device is ever put into a statement. One unknown name refuses the whole transaction.
3. **Opens a Postgres transaction and claims the upload**, by inserting the transaction's id into `sync_uploads`. If that row is already there with an outcome, this is a retry: the stored outcome is returned and nothing is applied.
4. **Locks and reads each row** it is about to touch, with `SELECT … FOR UPDATE`, and decides what the operation really is from what it finds. A `PUT` for an id that exists is an update of the columns that differ. A `PUT` for one that does not is an insert, made so that losing a race to another insert is noticed and the operation is judged again as an update. A `PATCH` or `DELETE` for a row that is gone does nothing.
5. **Evaluates the [write rule](#the-write-rules)** on the operation as decided: the principal, the row as it is, the row as it would be.
6. **Applies and commits**, storing the outcome in `sync_uploads` in the same transaction. If any operation was refused, every write in the transaction is undone and only the refusal is stored.

**Responses.** A refused transaction returns `200` with the refusal in the body. PowerSync's guidance is specific: an error response is retried indefinitely and blocks everything queued behind it, so a refusal is acknowledged, and only a temporary fault — Postgres unreachable — returns `5xx` to be retried.

**Retries.** A device retries an upload whenever it did not hear the answer, and that includes the case where the write was applied and only the answer was lost. Applying it again is not harmless: in the spike such a retry replaced a correction another device had made in between. The record in `sync_uploads` is what makes a retry safe. It is written in the same transaction as the writes, so a transaction is applied exactly once and every retry gets the first answer. What names a transaction is an id its own mutation makes, at random, when it writes: a row in a table PowerSync uploads and keeps nothing of. The first design used the device database's id with PowerSync's number for the transaction, and that numbering starts again when a database is emptied, so a later transaction could have been taken for an earlier one and never applied. Records are pruned after ninety days.

**Conflicts.** Two devices changing different fields of one row both win, because a `PATCH` carries only changed columns. Two devices changing the same field: the later upload wins, which is what Instant does today. Where that is the wrong answer the table's rule says otherwise, and one does — a claim, below.

**The upload throttle is lowered.** The SDK waits up to a second before uploading by default, and in the spike that wait was nearly all of the time a write took to reach another device: a median of 870 ms with the default, 43 ms with `crudUploadThrottleMs` at 50. The connector sets it to 100.

### Refusals

A refused write has already shown on the device as done. The device puts its copy right at the next sync, but the person needs to be told, and may not be looking: the upload can happen minutes later, in the background, or after someone else has picked up the device.

So a refusal is a row. The route writes it to `write_refusals` — who, when, the mutation's label, the reason — in the transaction that records the outcome, and the table syncs: to the person who made the write, on whatever device they next sign in to, and to parents. The app shows a toast if that person is looking, and keeps the row in a list behind the sync badge until they dismiss it. Because it is an ordinary table, a refusal can also be read in any Postgres client.

Writes that could not be sent at all are a different case, covered under [one database per person](#one-database-per-person).

### The write rules

`packages/data/src/policy/` holds one entry per table a device may write: who may insert, who may update and which columns, and who may delete, given the principal and the row. Anything not listed is denied.

It starts from `instant.perms.ts`; [Appendix B](#appendix-b--the-write-rules-today) gives today's rules in the form they are translated from. **A person keeps every ability the app gives them today.** Four things are stricter than the Instant rules, each on purpose:

- **Tables that stop syncing** cannot be written from a device ([which](#tables-that-never-reach-a-device)).
- **The PIN hash** is set through a server route, never by a device.
- **Money** is written only by the server ([below](#money-is-written-only-by-the-server)).
- **A completion that stands belongs to whoever completed it.** A write that would hand it to someone else is refused, for a parent as for a kid. This is what makes first claim win: the second device's `PUT` finds the first's row, is judged as an update of it, and is refused. No screen changes a completion's owner today, so nobody loses anything.

One thing is less strict, from David's decision of December 27, 2026: a kid may bring their own series' next sitting forward, and put it back, where a parent has allowed working ahead on it.

Two things are looser, also on purpose. **A kid checks off and unchecks anyone's chore, and is named on it.** An older child marks off a younger one's chore once it is done, because the younger ones have no device to do it on. The completion stays the younger child's, and `marked_by` names the one who made the change, so the paper trail is on the row as well as in the history. Under the Instant rules a kid could make a completion for a brother or sister but never change it afterwards, so a mistake could not be undone. David decided this on 18 October 2026: "a normal and very important part of the app", which is "not meant to be a locked down environment".

**A completion that has been unchecked can be taken by another kid.** Under the Instant rules a kid may change only a completion that is theirs, so an up-for-grabs chore that one kid checked off and unchecked could not then be done by another: the one completion that chore has for the day still belonged to the first. A parent could always take it. A cleared completion records nothing, so nothing is lost by letting it go; one a parent has marked as not done stays where it is. David approved this on 13 October 2026: the app is meant for a family where people help each other.

**A checkoff has one row, whichever device makes it** (December 25, 2026). Its id is made from the chore, the person and the day, so two devices that check off the same chore while offline write the same row, and the first to arrive stands with its time and its maker. The second is not refused; it changes nothing. A chore a parent has marked "not done" stays that way when a kid's earlier checkoff arrives late, and the kid is told. A change of more than 2,000 rows is refused on the device as it is made, and by the server if one arrives, so it cannot hold up what was written after it.

One table is new and so has no rule to translate: a row of `write_refusals` can only be marked dismissed, by the person it belongs to or by a parent.

The rule functions are pure — operation, current row, proposed row, principal — so the same file runs in two places: inside a mutation on the device, for an immediate refusal, and in the upload route, where it is authoritative. A device can be modified; the server check is the one that counts.

**How the rules are tested.** By behavior, against a real Postgres. Each table has a case for every principal and operation Appendix B names, and for the ways a device can lie or be late: a `PUT` over an existing row, a change of owner, a transaction that changes both a row and the row its rule depends on, a retry after a commit with another device's write in between, an upload under a session that has ended, and two uploads racing for one row. The two existing contract suites compare the text of the rules in `instant.perms.ts`. They keep that file from changing by accident, and they serve here as a checklist of what needs a case, but they do not show that any write is refused. The live matrix, which does send real writes to Instant, is ported case by case.

### Money is written only by the server

Approved by David on 12 October 2026. It is the one place this migration takes an ability away on purpose, and it takes it from a modified client, not from a person.

Today's rules let any signed-in device create a ledger row, and let a parent's device write any column of an envelope, its balances included. The app does not use that freedom for money: deposits, withdrawals, transfers, payouts and archiving all go through `/api/finance/mutations`, which reads fresh, checks the invariants and writes ledger and balance together. But the rules permit a device to go around the route, and an upload endpoint that translated them faithfully would permit it too.

From cutover:

| | A device may | Only the finance routes may |
| --- | --- | --- |
| Ledger rows | Read | Insert. Nobody updates or deletes |
| Envelopes | Change the name, description and goal, and choose which is the default — a parent for anyone, a kid for their own | Create, archive |
| Balances | Read | Write, in the same transaction as the ledger row |

**One request is carried out once** (December 25, 2026). A deposit, a withdrawal, a transfer, and making or archiving an envelope each carry an id the device gives them. The server records the id with its answer in `finance_requests`, in the same transaction as the money, and answers a repeat as it did the first time. The device keeps the id while the same change goes unanswered, for up to ten minutes, so a second tap after a lost answer is the same request. A deposit is money from outside the app, and only a parent can make one, as every screen already had it. A payment into an envelope that is below zero is always taken.

Four places in the app write these from a device today, and each moves:

- **A new member's first envelope** is created with the member, in `FamilyMembersList`. The device still creates the member. The envelope is made by the server's existing `create-initial` operation, which the form calls once the member has uploaded, and which the allowance page already calls for any member who has none.
- **Editing an envelope** (`updateEnvelope`) writes the name, the goal and the default flag together. Name, description and goal become device mutations, `renameEnvelope` and `setEnvelopeGoal`, with their history event. The default flag leaves it.
- **Choosing the default envelope** (`setDefaultEnvelope`) clears one row's flag and sets another's, from the device. It stays a device write, by David's decision of 13 October 2026, so a kid can still do it offline. What changes is where the choice is kept: it becomes one column on the member, `default_envelope_id`, in place of a flag on every envelope. That a member has exactly one default then needs no rule to keep it, on a device or on the server, and two devices that choose differently offline leave one default, the later, not two. A parent may set it for anyone and a kid for themselves, to an envelope of that member's that is not archived. The finance routes read it, and move it when they archive the envelope it names.
- **Reconciling a balance** (`reconcileEnvelope`) replays an envelope's ledger on a parent's device when the allowance page opens, and rewrites a balance that disagrees. The route gains `reconcile`, for a parent, which does the same under the envelope's lock; the page calls it and shows the same notice. With ledger and balance written in one database transaction, a disagreement should no longer arise from the app at all — only from an edit made by hand in Postgres.

**What a person notices.** Nothing. Everything the app lets someone do with money today, it lets them do afterwards, online or off as now.

**What does not change yet.** The live app keeps today's Instant rules until cutover. Tightening them there would be a second change to a database that is about to be left, with its own risk and nothing gained.

## Identity and sessions

Today the server verifies a PIN, asks Instant to mint a token for a synthetic user, and writes the principal's type and family member id onto that user's `$users` row. Rules read them from there, API routes authenticate by asking Instant to verify the token, and components read `db.useAuth()`.

| Today | After |
| --- | --- |
| Instant refresh token, cached on the device | A session token this server issues: random, stored hashed in `auth_sessions`, revocable |
| `$users.type`, `$users.familyMemberId` | Columns on the session row, and claims in the PowerSync token |
| `adminDb.auth.verifyToken` in `lib/request-family-member.ts` | A lookup in `auth_sessions` |
| `db.useAuth()` returning an Instant user | `usePrincipal()` from the data layer's session module |
| Six `instant-auth-*` token routes | Routes under `/api/auth/`, and `GET /api/sync/token`, which exchanges a session for a signed token PowerSync accepts |

- **A session is one principal on one device**, and it is in one of three states. *Active*: it can do whatever its principal may. *Draining*: it can upload what its database still holds, fetch the tokens that needs, and nothing else — no money, no messages, no new sign-in. *Ended*: it can do nothing.
- **The PowerSync token** is signed with an asymmetric key and carries `sub`, `aud`, `iat`, `exp`, a `kid` header, and two claims the streams read: `type` and `family_member_id`. PowerSync requires those standard fields and recommends lifetimes between 5 and 60 minutes ([custom authentication](https://docs.powersync.com/configuration/auth/custom)); this plan uses 10. The SDK asks for a fresh one before expiry by itself.
- **The key pair** is generated by a setup script. The private half goes to the app, the public half into the PowerSync configuration.
- **PIN verification, the scrypt hashes and device activation do not change.** Family members keep their PINs; nobody re-enrols. Wrong PINs are counted in `pin_tries`, one row for a person, before the PIN is looked at (December 25, 2026): three tries, then waits of 1, 2, 3, 4, 5, 10 and 15 minutes. A new PIN is 4 to 6 digits, a parent may have none, and a session ends when its person's role or PIN changes. Wrong device activation keys are counted the same way in `activation_tries`, one count for the household whichever way a key is given: ten tries, then the same waits. A key of fewer than 16 characters is pointed out in the server's log as it starts. A list of devices, each with a token of its own that can be ended, comes with [the readiness build](#phase-8--rehearsal-and-cutover).
- **Existing sessions do not carry over.** Every device signs its member in again once after cutover.
- **Audit fields.** `allowanceTransactions.createdBy` holds an Instant user id today. New rows hold the session's principal id; old rows keep their old value as an opaque string. `createdByFamilyMemberId` is unaffected and remains the field that names a person.

In Phase 1 the session module is introduced over Instant, like the rest of the data layer, so components stop touching `db.useAuth()` before the backend changes.

### One database per person

A shared device moves between people: a kid, another kid, a parent who steps in for a few minutes and is signed out again after fifteen idle. Each may see different things — a parent every message thread, a kid only their own — and each may leave writes that have not uploaded yet.

The first version of this plan kept one database and one upload queue per device and changed the token underneath it. That cannot be made safe. A queue holding one person's writes is uploaded under whoever is signed in when the network returns. Parent-only rows stay in a database the interface is now showing to a kid. And nothing on the device remembers, after a restart, whose a queued write was.

So **a database belongs to one principal.** Its file is named for the installation and the principal — the shared kid session, a kid by member id, a parent by member id — and it is only ever opened with that principal's session. Whatever is in it was synced for that person. Whatever waits in it was written by that person, and is uploaded as that person. The interface has one database open at a time: the signed-in person's.

When the person on a device changes:

- **The interface switches once**, when the other person's database holds what every page needs: at once if it was kept, and otherwise when the first of the streams is in, about a third of a second after the PIN with this family's data, or after three seconds whatever is in. The rest goes on arriving, and each page shows what it is about when that is here.
- **The database left behind is closed to the interface.** If nothing in it is waiting to upload, its session is ended. If something is, the session is narrowed to draining and the device goes on uploading from that database in the background, as that person. When the queue is empty, the session is ended.
- **What it holds is kept for that person's next login**, which shows it at once and is sent only what has changed since. It has no session, so it syncs nothing, and the app opens it to nothing but their PIN, which the server checks. It is emptied when they have not been back for 60 days, when they are no longer in the family or no longer a parent, and when the server itself ended their session. Until December 27, 2026 it was emptied at every logout. David asked whether it had to be, and accepted what keeping it means: **the file is not encrypted**, so someone who can use the browser's own tools on that device could read what the last login was sent, a parent's messages and money among it. The browser's database engine can encrypt its file, with a key the server would hand out after the PIN. That is not built.
- **One database stays open behind a login: that of the person the device rests on** — its owner on a personal device, and on a shared one the kid or shared session it returns to when a parent is signed out. A parent stepping in opens the parent's database beside it. Signing the parent out goes back to a database that is already there, so it works with no network, as it does today from a cached token.

**Whom a device rests on** is decided at each login by one function, [login-rule.ts](../packages/data/src/session/login-rule.ts) ([7.7D.9](chore-walkthroughs/large-families/implementation-plan.md#9-checking-off-chores-with-nobody-logged-in)). "Remember me" makes the device that person's, with no time limit. Without it they are only using it: they are logged out after 15 minutes untouched, and the device goes back to the child it rests on, or else to the shared session. It never goes back to a parent. With the shared session showing, someone may be picked to check off chores. That is kept on the device, opens no database and asks nothing of the server. While someone is logged in over the resting database, that database goes on sending what it holds, but isn't emptied.

A parent's authority is therefore on a shared device only while the parent is signed in, plus however long the parent's last writes take to upload. Idle sign-out does not turn into the device holding a parent's authority indefinitely: a draining session can do nothing but finish its uploads, and it ends after a day whether or not it has.

**When a queue cannot be sent.** A session can end with writes still waiting: it expired on a device that was offline for a long time, its day of draining ran out, or a parent revoked it. The upload route answers `401` and the device stops trying. The writes are neither dropped nor uploaded as someone else. They stay in that person's database, the device says so — "3 changes by Dad are waiting for Dad to sign in" — and they upload when that person next signs in on that device, under the new session. A parent can discard them instead, after seeing what they are.

**Tabs.** The signed-in person belongs to the browser, not to a tab: every tab shows the same person, and when one tab changes person the others are told and follow. Tabs showing the same person share that person's database, so a write in one appears in the others at once, with or without a network. They do not each sync. Where PowerSync uses a shared worker, which is Chromium and Firefox on a computer, one connection serves every tab. Where it does not — Safari, every browser on iOS, and Android — only one tab at a time holds the connection, and the others see what it brings through the shared database ([multiple tabs](https://docs.powersync.com/client-sdks/reference/javascript-web#multiple-tab-support)). Either way one set of credentials is in use per database, and it is that database's own. Two tabs caught briefly out of step, each showing a different person, are on different databases with different sessions; in the spike neither saw nor uploaded anything of the other's, in all three engines. What happens when the tab holding the connection closes is checked in the slice.

**What it costs.** Someone's first login on a device waits for the first part of a fill. Nobody but the resting person can sign in offline, which is already true: checking a PIN needs the server.

**The installation and the data generation are part of the file's name**, so that a phone pointed at a different server, or a server whose data has been replaced by an import or a restore, never opens a database built from something else ([the cutover protocol](#the-cutover-protocol)).

## The server on Postgres

`lib/server/db.ts` exposes a typed Kysely connection. Each server module that uses the Admin SDK today is rewritten against it, keeping its exported functions so the routes that call it do not change.

- **Finance.** A mutation becomes one transaction that locks the envelope rows it touches — always in the same order, by id, so two transfers in opposite directions cannot deadlock — reads them, checks the invariants, and writes the ledger row and the balance together. It gains one operation, `reconcile` ([money](#money-is-written-only-by-the-server)). The transaction-building in `lib/currency-utils.ts` and `lib/allowance-payout.ts` retires; their pure calculations stay shared. The in-process lock in `lib/finance-mutation-lock.ts` is no longer what protects the ledger. The roadmap's rule against [running more than one instance](../roadmap.md#decided-against) is left standing — presence, below, still assumes one.
- **Messaging.** Thread, membership, reaction and acknowledgement uniqueness move from key lookups to constraints, and an idempotent send becomes an insert that does nothing on conflict. Whoever opens a discussion is a member of it from then on, and an only parent may start one alone. Removing a message deletes its attachments' rows, and the thread shows the newest message still standing. The import does the same for a message removed in the old app (December 25, 2026).
- **Calendar sync.** One advisory lock per account replaces the lock table, held on a connection taken from the pool for the run and given back when it ends ([designed out](#what-is-designed-out)). A calendar that cannot be read does not keep the others out: they are brought in, the run is recorded as `partial`, and Settings names the calendar. A refused password stops the run, since it is the same for them all (December 25, 2026, in both apps).
- **Members and PINs.** `lib/instant-admin.ts` splits into a members module that reads Postgres and the session module.
- **Shortcuts, the content queue, exchange rates, the server actions** are direct ports.

The three backfill scripts repair Instant data and are retired with it. The two report scripts are rewritten against the server connection.

### Nepali dates that stay right

How long a Bikram Samvat month is cannot be worked out. Nepal's calendar committee settles a year shortly before it begins, usually around February, and every table made earlier is a guess. The committee is the Nepal Panchanga Nirnayak Bikas Samiti (npns.gov.np). It publishes a printed calendar in a PDF, and not as data. So the server reads three sites that people use, none of them official: Hamro Patro, nepalicalendar.rat32.com and ashesh.com.np. It also reads the table of [sambat](https://github.com/rjach/sambat), which lists only years that somebody has checked against the committee's PDF.

- **When.** The [check](../lib/server/nepali-calendar.ts) runs in the production server, 90 seconds after it starts and then every hour, and most hours has nothing to read. This year and the next two are read weekly. The coming year is read daily from Magh, in January, until Baisakh is over. `NEPALI_CALENDAR_CHECK=off` turns it off. It does nothing while the deployment is on InstantDB or changes are paused.
- **What is believed.** A site's year counts only if [its pages hold together](../lib/server/nepali-sources.ts): each date of a month once and in order, and each month beginning where the last one ended. Once sambat has a year as the committee's, that is taken as soon as one of the three sites has the same, even if the other two still agree on something else, and parents are told that it is settled. Until one does, the year is left as it is. Before the committee publishes, a year is taken when two sites agree on all twelve months. Either way it must begin the day after the year before it ends. The app says nothing about itself to the sites: no name, no address, no data.
- **What happens.** In one transaction the year is written to `nepali_years`, every event that keeps to a Nepali date is moved, the change is written to `nepali_corrections` for the parents, and the history gets an entry. Every device then [draws its dates](../packages/data/src/calendar/nepali-years.ts) by the new lengths, without a new version of the app.
- **Who is told.** `nepali_corrections` syncs to parents only. A parent may set only who confirmed it and when, and the first to do so stands. `nepali_corrections_left` has the parents who have seen one and left it to the others, and hides it from them for as long as another parent has not.
- **When it cannot read.** After 28 days without two sites agreeing on this year, the nightly health report says so. A site that changes its pages gives nothing, and the others go on.

An event that keeps to a Nepali date has it in `calendar_items.nepali_start`, as `2084-03-01` for Asar 1, or `2084-03-last` for the last day of Asar. One on the 32nd is on the 1st of the next month when its own has 31 days. Its Gregorian day is written beside it as for any event, so nothing else has to know. It repeats [on the Nepali calendar](../packages/data/src/calendar/nepali-repeat.ts), every so many months or years. A rule that names weekdays or days of the month, or that repeats by days or weeks, belongs to the Gregorian calendar and cannot be tied.

## Presence and typing

PowerSync has no equivalent of Instant's rooms. The message screens use one for "who has this thread open" and the typing indicator.

The messaging area gains `useThreadPresence(threadId)`. Behind it is a small in-memory module in the Next server with one route: a device posts a heartbeat while a thread is open, saying whether it is composing, and reads back who else is there, every second while the thread is on screen (each device hears of the others only when it asks, and writing counts as writing for a second and a half after the last key, so a slower beat would miss a few words typed). It is correct for a single app instance, which is what this deployment runs.

## The web client

- **Workers and WebAssembly.** PowerSync's web SDK runs SQLite in a worker. On Next 16 with Turbopack the worker files are copied into `public/@powersync/` by a `postinstall` step, and `next.config.js` gains `turbopack: {}` and `images.disableStaticImages: true` ([Next.js guide](https://docs.powersync.com/client-sdks/frameworks/next-js)). The app imports no static images, so the second setting costs nothing.
- **The connection is a WebSocket**, for now. PowerSync's web SDK defaults to HTTP streaming. In the spike Playwright's WebKit held the start of that stream for twenty seconds, so a first sync, and every reconnection after it, would wait that long; over WebSocket it took under a tenth of a second, and Chromium and Firefox were equally quick either way. That is one engine build on one machine with no proxy in between. It stands until Safari itself has been tried through the real reverse proxy, which confirms it or changes it.
- **A database is opened once per person**, outside React's effects, with the plain `database: { dbFilename, vfs, worker }` options. The SDK's README shows an older form that fails, and opening inside an effect opens it twice in development.
- **The service worker** leaves everything under `/powersync/` alone, since the sync stream shares the app's address, and caches the app's shell and PowerSync's worker and WebAssembly files, so the app can start with no network. In the spike Chromium and Firefox do, from a browser process started offline. Playwright's WebKit does not load the page at all in that test, with or without the extra caching, so whether an iPad starts offline is not known until one is tried.
- **Server rendering.** The SDK does nothing during server rendering. The app's data components are already client components behind the session provider.

### Browsers and devices

**The promise: anyone the app works for today, it works for afterwards.** The family uses it on iPads and iPhones, in Safari, Orion and Firefox. Other people run their own copies on devices nobody here can see. So the bar is not a list of the family's devices; it is whatever runs the app now. That is already defined: Next 16 supports Chrome and Edge 111, Firefox 111 and Safari 16.4 onward ([supported browsers](https://nextjs.org/docs/architecture/supported-browsers)), and the native app requires iOS 15.1. This migration must not raise either floor.

The browser matters because on the web the local database is SQLite running inside the page, and browsers differ in where a page may keep a database, whether its tabs can share one, and when the browser may throw it away. The native app has none of this: it uses the phone's own SQLite.

What matters is the engine, not the name on the icon. There are three:

| Engine | Where | Who |
| --- | --- | --- |
| WebKit | Every browser on an iPhone or iPad — Safari, Orion and Firefox alike — and Safari and Orion on a Mac | The family, mostly |
| Gecko | Firefox on a computer or on Android | The family, wherever Firefox is used off iOS |
| Blink | Chrome, Edge and their relatives, including on Android | Probably other people's copies |

PowerSync supports all three ([supported platforms](https://docs.powersync.com/resources/supported-platforms)). The differences that shape the work:

- **Where the database is stored.** PowerSync offers IndexedDB and several modes built on the browser's private file system. One of the latter, `OPFSCoopSyncVFS`, is the mode it recommends for Safari and iOS and the only one it lists as handling several tabs on every major browser ([web SDK](https://docs.powersync.com/client-sdks/reference/javascript-web)). It is the default here. The choice is made per browser at startup, not once for everyone.
- **Private windows.** The private file system is unavailable in Safari's and Firefox's private windows. The app falls back to IndexedDB there, and if that fails too, to an in-memory database: it works while online, keeps nothing once the page is closed, and says so.
- **Several tabs.** Tabs showing the same person share one database and one connection between them; where PowerSync turns its shared worker off — iOS, Safari and Android — one tab at a time does the syncing and the rest read what it brings. Nothing in the data layer may assume the tab it runs in is the one connected. [One database per person](#one-database-per-person) says what tabs mean for who is signed in.
- **Being put in the background.** iOS suspends a page shortly after it leaves the screen. The sync connection drops and resumes when the app returns, as Instant's does now.
- **The browser clearing storage.** Safari has been reported to clear a site's stored data after a week without a visit, with apps added to the home screen exempt. The write-ups are old and this is checked on real devices rather than assumed. It is the same exposure the app has today with Instant's offline cache. Synced data simply downloads again; only writes not yet uploaded are at risk, so the app asks the browser to keep its storage and the sync badge shows how many changes are waiting.
- **The oldest browsers.** Everything measured so far ran on current engines. The floor — Chrome 111, Firefox 111, Safari 16.4 — has not been tried, and current engines say nothing about it. An iOS 16.4 simulator and one old desktop build of each engine are tried in [Phase 7](#phase-7--the-data-layer-on-powersync).

**A browser that cannot run the app is told so.** A startup check for what PowerSync needs shows a plain screen naming what is missing, instead of a blank page. For someone on an old device this is the difference between a known limit and a mystery.

**How it is checked.** Playwright runs only Chromium today. It gains Firefox and WebKit, and the sync and offline end-to-end tests run on all three, which covers engines the family does not use. Playwright's WebKit is not iOS Safari, so real devices are still needed: an iPad and an iPhone, each in a Safari tab, as a home-screen app and in Orion, and Firefox wherever the family uses it.

**For other people running the app** the larger change is on the server, not the device: their deployment gains Postgres and the PowerSync service, and their reverse proxy one more rule, sending a path to it. The upgrade guide says so first. [It exists](upgrade-from-instantdb.md) as far as the data goes: someone can export their own data and rehearse its import today, with nobody else's help, and is told plainly whether it will import.

## The phone

- `@powersync/react-native` 2.x uses `@op-engineering/op-sqlite` (17.1 or later, below 19) directly. The app already ships native builds, so no capability is lost.
- **One database per person** applies exactly as on the web. The phone has no tabs and its storage is the phone's own, so none of the browser questions arise.
- **The development build carries both backends.** It starts on the server configuration it cached, refreshes that configuration on launch and remounts the providers if it changes. The server URL scopes the Keychain session and database files. The manager also checks the installation and data generation. A PowerSync server opens the pages under `mobile/app/sync/`, of which Today, Chores, Tasks and the countdown are built. An Instant server opens the old app. It follows [the cutover protocol](#the-cutover-protocol), including the journal of unconfirmed Instant writes. The other tabs are still ahead.
- **The Expo upgrade in [Scope 0](../roadmap.md#scope-0--dependency-maintenance)** stays separate from the change of sync library, either before the slice's phone work or after cutover. [S2](#implementation-log) showed Expo 54 can run the native SDK on both simulators.

## Infrastructure

Added to `docker-compose.yml`:

- **`postgres`**, with `wal_level=logical`. It holds the app database and a second database for PowerSync's own storage, which is supported on the same server from Postgres 14 ([self-hosted configuration](https://docs.powersync.com/configuration/powersync-service/self-hosted-instances)).
- **`powersync`**, the `journeyapps/powersync-service` image pinned to a version, with its configuration and the sync configuration mounted. PowerSync's guidance for a minimal deployment is 512 MB and one vCPU ([deployment architecture](https://docs.powersync.com/maintenance-ops/self-hosting/deployment-architecture)).
- Four jobs that run only when called, under a `maintenance` profile, and **`scripts/powersync/nightly.sh`**, which the host's scheduler runs to call them in turn. This is how Budgeter's backup is arranged.
  - **`fo-backup-files`** copies the uploaded files, and what the storage keeps about each, to `files` in the backup folder. It only adds, so a file deleted in the app can still be found there.
  - **`fo-backup`** dumps the app's database with `pg_dump`, reads the dump back to be sure it can be restored, deletes dumps older than `BACKUP_KEEP_DAYS`, and records that it ran. PowerSync's own database is not dumped: everything in it is worked out again from the app's.
  - **`fo-offsite`** copies the dumps to an rclone remote, `BACKUP_OFFSITE_REMOTE`, and only ever adds to it. Instant Cloud has been keeping this family's backups; after cutover nobody does unless this job runs, and a dump kept only on the disk it describes is lost with it. Where the machine's own backup already takes the folder, `BACKUP_OFFSITE_REMOTE=external` says so, the job does nothing, and the app asks no more: that is David's arrangement, by his word of 13 October 2026. Set to neither, the job says it has nowhere to copy to and the health report repeats it.
  - **`fo-powersync-compact`** compacts PowerSync's storage, which its documentation asks for daily.

Postgres gets a replication role for PowerSync with read-only access and a publication named `powersync` listing the synced tables ([source database setup](https://docs.powersync.com/configuration/source-db/setup)).

**A cap on what replication may hold back.** PowerSync reads Postgres through a replication slot, and Postgres keeps its write-ahead log for as long as a slot's reader has not caught up. If the PowerSync service stops for long enough, that log grows until the disk is full and Postgres stops with it — a sync outage becoming a database outage. `max_slot_wal_keep_size` is set, so Postgres drops the slot instead; PowerSync then copies the synced tables afresh when it returns, which at this size is quick.

**Health.** To an activated device, `/api/health` reports whether the sync service is connected to the database and how far behind it is, and when the database was last backed up, copied off the machine and compacted. Each thing that wants attention is a sentence under `data.attention`: a stalled sync or a missed backup is seen before it matters. So is `DATA_BACKEND` naming one backend while the `installation` row names the other, which the server also logs as it starts. The nightly jobs record themselves in `maintenance_runs` for it to read. To anyone else it answers only `ok`, which still means only that the app is up, so a missed backup does not restart the container.

**Devices reach the PowerSync service at a path on the app's own address**, `/powersync/`, which the reverse proxy sends to the service with the prefix removed, WebSocket upgrades passed and response buffering off. It needs no hostname or certificate of its own, and because the browser sees one origin there are no cross-origin rules to get right. This is the arrangement David's other app, Budgeter, runs PowerSync 1.26.1 under behind Caddy; here the proxy is nginx, and the equivalent rule has still to be tried. A staging copy does need a hostname of its own for the app, since a browser keeps storage, the service worker and the activation cookie per address, and staging must not share them with the live app.

New environment variables: `BACKUP_DIR`, `BACKUP_KEEP_DAYS`, `BACKUP_OFFSITE_REMOTE` and `RCLONE_CONFIG_DIR` for the nightly jobs; `DATABASE_URL`, `DATA_BACKEND`, `POWERSYNC_JWT_PRIVATE_KEY`, `POWERSYNC_JWT_KID`, the two halves of the key's public part, and the `PS_`-prefixed values the PowerSync configuration reads. **Nothing about the backend is compiled into the web build.** One image runs on Instant or on PowerSync, on staging or in production; what differs is read by the server from its environment and from Postgres, and given to the client when it starts. A deployment with no `DATABASE_URL` is on Instant, which is every deployment today, including other people's until they follow the upgrade guide. `DATA_BACKEND=powersync` is read by the server as it runs and, while only part of the app is on PowerSync, sends every page to the part that is. The image runs on Node 24.

**Browsing the data.** The equivalent of Instant's Explorer is any Postgres client. An edit made there reaches devices the same way an Explorer edit does today. PowerSync's own dashboard is not available when self-hosting; its [Sync Diagnostics Client](https://docs.powersync.com/tools/devtools-overview) shows what one token has synced.

## Moving the data

`scripts/migrate/export.mjs` reads every entity through the Admin SDK, page by page, and writes one file per entity. It can only read: the SDK is wrapped so that nothing in the file can reach a write. `scripts/migrate/census.mjs` reports what the export holds against what the schema declares. `scripts/migrate/import.mjs` applies the mapping and loads Postgres in one transaction, and `scripts/migrate/verify.mjs` checks the result. `scripts/migrate/rehearse.mjs` does both against a Postgres that lives only inside the process, for trying an export before there is a database to load it into. A row the new schema cannot hold is never dropped: it is written to a file beside the import's report, with the reason.

The export uses the layout of Instant's own nightly backups, so the import reads either. Someone running their own copy can migrate from a backup downloaded with Instant's CLI and never run the export at all.

**The census** is the export's first use and feeds the schema design:

- every attribute actually stored, against the schema file — this is where the undeclared attributes show up;
- for each attribute, the JavaScript types and, for dates, the string formats present, which decide each column's type and conversion;
- relations whose link and duplicate attribute disagree, and links that point at nothing;
- values that would violate a planned constraint, so each is resolved before the constraint is written;
- row counts and sizes per table, which settled [that history and messages sync in full](#reads-the-sync-configuration).

It was run on 12 October 2026 and its findings are in the log.

Because the schema is redesigned, a row is not expected to look the same after the move, so **verification** is done at five levels. An import and a check that shared one mapping would share its mistakes, so the checks compute what they expect from the export's raw files, without the mapping.

- **Rows.** Counts per table against the export, and for every converted value a round-trip check: the stored `timestamptz` renders back to the instant the original string named.
- **Relations.** For each relation, the ids on each side as the raw export has them, against what a query on Postgres returns: every chore's assignees, every thread's members, every task's series.
- **Money.** Every envelope's balances and every member's transaction count and totals, worked out from the raw export and from Postgres separately, and compared one by one.
- **Behavior.** The [parity suite](#testing): every read in the data layer returns the same result from the Instant implementation over the live data as from the PowerSync implementation over the imported copy.
- **By eye.** **(you)** A short list of things David knows the right answer to — this week's chores, each kid's balance, the last few messages — looked at on staging.

Files in MinIO are not touched. Their URLs are stored as values and cross unchanged.

The scripts and the mapping are documented in the README for other people running the app.

## The cutover protocol

This was made for the day of the move, and is how the server speaks to every device now: to pause changes, to require a new version, and to replace the data after a restore. The copies of the app are not all within reach: a tab left open since last week, a build held in a service worker's cache, a phone in a drawer, a device that is offline with changes it has not sent. Changing a setting on the server does not reach them. This is what does.

**What the server says.** One row in Postgres, `installation`, holds three things. Clients read them from `/api/client-config`, and the server sends them in a header, `x-family-installation`, with every answer from its routes. [One script](../scripts/powersync/installation.mjs) sets them.

- the **data generation**, which changes whenever the data under the app is replaced, as after a restore;
- the **oldest build** allowed to run;
- whether **writes are frozen**.

**What a client does with it.** It asks at startup, whenever it returns to the foreground, and every minute while it is on screen; and it learns from the header at its next request in any case.

- *Writes are frozen:* mutations refuse, under a banner saying so. This is one check in the data layer, not one per screen. The server's own routes refuse writes too.
- *A newer build is required:* the web app discards its cached files and reloads; the phone says an update is needed.
- *The generation has changed:* the client stops, deals with what it has not sent, and restarts on what the server now says. A local database made under another generation is never opened.

**Every device reports in.** With each check a device tells the server which build it runs, who is signed in, how many writes it has not sent, and how old the oldest is. Settings lists every device seen in the last month, for parents. "Every device is online and synced" stops being something assumed on the day and becomes a list that is either clear or is not.

The count is the upload queue of the database on the device.

**After a restore from backup** the same machinery applies. The generation changes, every client discards its local database and fills again, and anything a device had not sent is shown to its owner, since the server it was written against no longer exists in that form.

## Working on main while this is in flight

This was how `main` stayed deployable on InstantDB while the new screens were built beside the old ones. It ended with the move, on December 28, 2026.

## Testing

- **The data layer** is tested per area against PowerSync's Node SDK, opened on a temporary file and never connected. It carries the real client schema, and its upload queue shows exactly what each mutation would send, so a test asserts both what the device now holds and what the server will be asked to apply. The suite still needs no running services.
- **The parity suite** runs each area's reads through both implementations — Instant over recorded live results, PowerSync over the imported copy — and compares the whole result, field by field. It is what makes "every screen still gets the data it expects" a test run instead of a manual tour.
- **The write policy** is tested by behavior, table by table, as set out under [the write rules](#the-write-rules). Cases that need one connection run against PGlite, an in-process Postgres reached through the ordinary driver.
- **The upload route** has integration tests for acceptance, refusal, atomic rollback, an unknown table or column, a `PUT` over an existing row, a retry after a commit with another device's write in between, an ended session, and the `5xx` path.
- **Sessions and databases**: changing person with writes waiting; signing a parent out with no network; what a draining session may and may not do; a session that ends with a queue; two tabs on one person and on two; and the tab holding the connection being closed.
- **The server services** run their existing integration suites against PGlite. It is a single connection, so whatever needs two — two uploads racing for a row, transfers in opposite directions, the same payout sent twice — runs against the real Postgres in the compose profile.
- **Through the real sync service**, without a browser: `npm run test:sync:live` starts a throwaway Postgres and the PowerSync service in Docker and runs real devices against them through the app's real routes, including two uploads racing for one row.
- **End to end**, `npm run test:sync:e2e`: Playwright runs the production build against the same throwaway stack, in Chromium, Firefox and WebKit. A case that needs a fresh start gets a new browser process, and a navigation that fails is a failure.

**What the suite cannot show.** The stand-in for Instant that the data layer's tests use answers every query and refuses nothing: it has no permissions, no uniqueness and no ordering. It tests the adapter's own logic and says nothing about Instant. Playwright's WebKit is not Safari, and current engines are not the oldest supported ones. These are why the checks marked **(you)** exist, and why the slice is run on real devices before anything is built on it.

Of today's 153 test files, the 17 that mock `@/lib/db` are rewritten to mock the area's hooks and mutations as each area is converted, and the 10 that mock `@/lib/instant-admin` follow the server modules. The two contract suites guard `instant.perms.ts` until it is deleted and go with it; the live suite is ported.

## Phases

Each phase ends with typechecks, the test suite and a production build passing. Items marked **(you)** need David's devices or his infrastructure.

The order is Phase 0, the start of Phase 1, then Phase 2. Phase 2 exists to change what follows it: every later phase is provisional until the slice has run and this document has been revised from it. After that, Phases 1 and 3 to 6 do not wait on one another beyond what is noted, and Phase 7 needs all of them.

### Phase 0 — The spike

The spike code stays on throwaway branches. Its findings and the resulting revisions to later phases belong here. **The simulator work is done. The checks marked (you) remain open.**

- **S1 — Web.** PowerSync's web SDK in this Next 16 app under Turbopack, in development and in the standalone Docker build, with the service worker caching its assets. Run it in Chromium, Firefox and WebKit under Playwright, in ordinary and private windows, with two tabs open. **(you)** Open it on an iPad and an iPhone — in a Safari tab, as a home-screen app, and in Orion — and in Firefox wherever the family uses it: does it load, work offline, start with no network, and survive being closed and reopened? Leave one untouched for eight days and say whether its data is still there.
- **S2 — Phone.** `@powersync/react-native` with OP-SQLite on Expo 54 and the New Architecture passed on both simulators on 22 December 2026. Physical device checks belong to the [phone development build](#phase-2--one-slice-end-to-end).
- **S3 — Service.** The self-hosted service with Postgres storage on the same server; `edition: 3` and the timestamp text a device actually receives; a token signed with an inline public key; a stream filtered by `auth.parameter('type')`; messaging membership through a join; a join table with a composite key and a built `id`.
- **S4 — Latency.** Time from a write on one device to its appearance on another, and replay of writes queued offline. PowerSync publishes no figure, so this is measured.
- **S5 — The query layer.** The chore-day read and the complete-a-chore write, written three ways: Kysely, Drizzle, and plain SQL strings. For the read, both a single joined statement and flat queries assembled in memory. It ran on generated data in a browser and on Node; the real data and a phone are left to the slice.
- **S6 — Switching principal.** Swap tokens without clearing the local database. It showed that approach to be fragile, and the review replaced it with [one database per person](#one-database-per-person).
- **S7 — Refusal.** A refused upload answered with `200`, and the local revert. Confirm a `PATCH` lists only changed columns, which the kid-safe rules depend on.
- **S8 — Test tooling.** Choose the in-memory SQLite and in-process Postgres used by the suite.
- **The review's experiments.** A database per person; two people in two tabs; a hostile `PUT`; two claims for one chore; a retry after a lost answer; a start with no network in a fresh browser process.

### Phase 1 — The data layer, over Instant

**Closed on 13 October 2026 where it stood.** Settings, the unit definitions, the family roster's read and, with the slice, the chore day were given their types, reads and mutations and an implementation over InstantDB, and the old screens that use them were moved onto it. That stays as it is until cleanup. No other area is moved over InstantDB, and no other old screen is edited: the rest of the app is built new, beside it, in [Phase 7](#phase-7--the-data-layer-on-powersync).

### Phase 2 — One slice, end to end

One feature on PowerSync, on a staging deployment, on a copy of the family's real data, built with the code that will ship and not a prototype of it. It is thin on purpose and complete on purpose: every layer the finished app has, for a few tables.

**What is in it.** Reading the household settings, the units and the family roster, which the data layer already has. Reading a day's chores. Completing a chore, undoing that, and claiming one that is up for grabs. Settings are the simple case. Completing a chore is the one that matters: it is the app's most common write, it is made offline, a kid may do it only for themselves, and two kids can claim the same chore at once.

**What that takes**, each piece in the form the later phases extend:

- The tables those reads and writes touch, as migrations, with their part of the mapping and the import, loaded from the export already taken. *Done on 12 October 2026.*
- Postgres and the PowerSync service in a compose profile for staging, with the setup of keys, roles and the publication. *Done on 12 October 2026, and run locally; not yet on David's server.*
- The app's own sessions for the kid, shared-kid and parent principals; the token route; and [one database per person](#one-database-per-person), with switching, the resting database and draining. *Done on 13 October 2026, below the screen.*
- The `family` stream for those tables, and the refusal streams. *Done.*
- The upload route [as specified](#writes-the-upload-endpoint) — the list of what may be written, the row lock, the record of uploads, the stored outcome — and the write rules for those tables. *Done.*
- The data layer's PowerSync implementation for settings, units, the roster and the chore day, beside the Instant one; and the chore day's types and mutations, designed with both in view. *Done, with the history tables a completion needs; the chore day over Instant waits for Phase 1 to resume.*
- The web provider: worker files, storage chosen per browser, the connection, the configuration route that says which backend to use, the sync badge and the list of refusals. *Done at `/sync`, and run in three browsers; not yet seen by David.*
- The same on the phone, in a development build. [Built on 22 December 2026](#implementation-log). **(you)** Check the chore day on the family's devices.
- **(you)** One staging hostname over HTTPS, with `/powersync/` on it sent to the PowerSync service. A browser allows the storage and the service worker this needs only on a secure address, and staging needs an address of its own so that it shares nothing with the live app.

Everything else in the app is absent from staging until its area arrives in Phase 7. The slice has the real settings screens and a plain chore-day screen of its own.

**What it must show**, as automated tests wherever a machine can run them:

- A completion made on one device appears on another, made online and made offline.
- A kid completes for someone else only with their own name on it, cannot award allowance, and cannot overwrite a completion by sending its id as though it were new.
- Two kids claim one chore offline: one holds it and the other is told.
- An upload whose answer is lost is not applied twice, with another device's write in between.
- A parent signs in over a kid, writes while offline, and is signed out: the kid's screen holds nothing of the parent's, the parent's write uploads as the parent when the network returns, and the parent's database is then gone.
- A session ends with writes waiting: they are kept, shown, and sent when that person signs in again.
- Two tabs, on one person and on two; and the tab holding the connection is closed.
- The chore day for a set of real dates matches what the live app shows. **(you)** Compare a few by eye.
- **(you)** On an iPad and an iPhone, in Safari, as a home-screen app and in Orion: it loads, syncs, works offline, and starts with no network.

**Done when** those pass, David has used it on his own devices, and the later phases of this document have been revised from what building it showed. If the design is wrong somewhere, this is the cheap place to find out.

### Phase 3 — The schema and the data

- The export script and the census, run against the live app, read-only. *Done on 12 October 2026.*
- The rest of the schema, as SQL migrations, following [the design rules](#design-rules), with the mapping file complete, a delete rule chosen for every relation. *Done on 13 October 2026: 55 tables in eleven migrations, 45 of them sent to devices.*
- Postgres and PowerSync in the production `docker-compose.yml`, with the cap on replication, the health report, the nightly dump and its copy off the machine. *Done on 13 October 2026, and run against a throwaway stack. Where the copies go is David's to say.*
- The client schema and its indexes, for every table. *Done with each table. The indexes are chosen from how each table will be read, not yet from the plans of real reads, which come with [Phase 7](#phase-7--the-data-layer-on-powersync).*
- The import script for everything, and [verification at all five levels](#moving-the-data). *Done for rows, relations and money: the live export imports and all 102 checks pass. Behavior comes with the parity suite in Phase 7, and by eye is David's, on staging.*
- **(you)** `/powersync/` on the app's address sent to the PowerSync service by the reverse proxy, and somewhere off the machine for backups.

Any design choice that would change what the app does, as opposed to how it stores it, is asked of David first.

Done when a fresh import of the live data verifies clean.

### Phase 4 — Identity

The slice's sessions, extended to everything that authenticates.

Built in the slice: `auth_sessions` with its three states, signing in and out, the sync token, `has_pin`, and the session manager with its tests. What is left:

- Every route that verifies an Instant token today — finance, messages, files, calendar sync — authenticates against `auth_sessions` instead, and the six `instant-auth-*` routes go.
- The same routes for the phone. A phone proves it is an activated device with a token in `Authorization`, where the web has a cookie, and the middleware lets only the routes under `/api/mobile/` through on that. The session, sync and configuration routes have to be reachable by it too.
- The server route that sets a PIN, and a parent ending someone's sessions on every device, which the server can already do and nothing yet asks for.
- A screen for what is waiting for someone to sign in. The slice shows it as a notice.

Done when the parent-elevation, idle sign-out and device-auth tests pass on both backends.

### Phase 5 — Sync and the write rules

The slice's streams, upload route and rules, extended to every table.

Built in the slice: the `family` stream and the two for refusals; the upload route; and the policy, with its tests, for the tables the slice has. Adding a table is now a fixed list of small things, each held to the others by a test: a migration that also adds it to the publication, its columns in the stream, its table in the device's schema, its entry in the policy with a case for each kind of person, and its part of the mapping and the verification. What is left:

- The two messaging streams. *Done with the messaging tables.*
- The policy for every other table a device may write, with [a behavioral case for every cell of Appendix B](#the-write-rules) and for each way a device can lie or be late. *Done: a matrix of every table, person and kind of write, sent for real.*
- The live permission matrix, ported. *Done: each of its 34 refusals is a case here, bar three for a table that is not carried.*
- Pruning of the upload record. *Done.*

Done when every case passes against a real Postgres.

### Phase 6 — The server on Postgres

- `lib/server/db.ts`; finance as locked transactions, with `reconcile`; messaging on constraints; calendar sync on advisory locks; members and PINs; shortcuts, the content queue, exchange rates, the server actions.
- The report scripts rewritten; the backfill scripts removed.

Done when the integration suites for those areas pass on Postgres, the concurrency cases among them on the real one.

### Phase 7 — The data layer, on PowerSync

The app, built new on PowerSync, page by page. The slice built what every page stands on: typed SQL, live reads that see one moment, mutations that ask the rules first and name their transactions, sessions and a database for each person, and the browser client.

For each page, the work is the same:

- Its area's types, reads and mutations, written on the device's database and tested against a real one.
- The page itself under `app/sync/`, with the interface of the page it replaces.
- A browser test of the page against the real sync service.
- **(you)** Use it on staging, beside the old page on the live app.

In this order, which is roughly how much each is used: the frame and its navigation; settings and the family; the chore day in full, with routines and the countdown; money; messages; task series; the calendar; what the family posts; history and files; the dashboards, which read everything else. Then the phone, screen by screen, on the same data layer.

Also in this phase: the service worker caching PowerSync's files; the storage-persistence request; the screen for a browser that cannot run the app; the oldest supported browsers tried; presence's server module.

Done when staging runs every page of the app on an imported copy of the live data, on the web and on the phone.

### Phase 8 — Rehearsal and cutover

**Done on December 28, 2026, more simply than this** ([log](#implementation-log)).

**The readiness build**, on Instant, deployed weeks ahead ([the cutover protocol](#the-cutover-protocol)): the configuration checks, the freeze, device check-ins and the parent's list of devices, the journal of unconfirmed writes, and on the phone both backends. Production gains Postgres at this point, holding only the `installation` row, the devices and the check-ins. **Built on 26 December 2026; not deployed.**

- **(you)** Deploy it, with Postgres beside the live app.

- **(you)** Install that phone build on every phone.

**Rehearsal**, on staging, against a self-hosted Instant loaded from a backup of the live app — new Instant Cloud apps cannot be created, and this is also most of [the fallback](#why-and-by-when), done once for real:

- The whole cutover below, start to finish, timed, with a tab left open on the old build, a device offline through the freeze, and a device holding unsent writes.
- A restore of the nightly dump into an empty Postgres, with PowerSync started against it and devices that hold older local databases: they must discard them, fill again, and show anything they had not sent.
- **(you)** Use staging on the family's real devices for a few days: chores, a countdown run, a message thread, an allowance payout, offline and back.

**Cutover**, on a quiet day:

1. The list of devices is clear: each on the readiness build, none holding unsent writes.
2. Freeze writes (`installation.mjs freeze`). Then turn on read-only mode for the app in the Instant dashboard — the stop for anything that did not hear the freeze — and wait 30 seconds.
3. Export, import, verify.
4. Set the backend to `powersync` (`installation.mjs backend powersync`) and advance the data generation (`installation.mjs new-generation`). Open clients restart on it, and phones at their next check. The server has a setting of its own, `DATA_BACKEND=powersync`, for which pages it shows: set it and restart the app in the same step. Then open `/api/health` on an activated device: if the two do not agree, `data.attention` says so.
5. Read-only checks on each kind of device; then write checks from David's session alone (`installation.mjs open-for <his member id>`), on a member and a chore made for the purpose and deleted after. **Until a real write lands, going back is free** — turn read-only off and set the backend back.
6. Lift the freeze (`installation.mjs thaw`). After that, fix forward: going back would discard everything written since.
7. Each person logs in once on their own devices with "Remember me" checked. Leave shared devices logged out, so they show everyone's name for checking off chores ([7.7D.9](chore-walkthroughs/large-families/implementation-plan.md#9-checking-off-chores-with-nobody-logged-in)). **(you)**

Keep the Instant app read-only and untouched until the August deadline, and download a final backup. **(you)**

### Phase 9 — Cleanup

**Done on December 28, 2026,** but for the reference documents and two unused packages in the phone's native project ([log](#implementation-log)).

- Delete every Instant implementation in the data layer and on the server, and with them the seam between implementations, the journal of unconfirmed writes and the choice of backend; the Instant packages, `instant.schema.ts`, `instant.perms.ts` and the suites that guard it, the `instant-auth-*` routes and the MMKV store.
- Rewrite `CLAUDE.md` and `AGENTS.md`, which instructed every agent to build on InstantDB. **Done on December 27, 2026.** What is left is the section listing what is deprecated, which goes when the code does.
- Rewrite the README's setup, finish [the upgrade guide for other people running the app](upgrade-from-instantdb.md) with the steps of the move itself, state the supported browsers and devices, and note the PowerSync licence.
- Update the reference documents in `docs/`.
- Close the roadmap items this makes moot: the hosted `choreManualStarts` deletion and the undeclared calendar attributes.
- Ship the phone build without Instant.

Done when a search of the repository for `instant` finds only history: this document, the audits and the changelog of what was removed.

## Risks

| Risk | What limits it |
| --- | --- |
| A browser that runs the app today cannot run PowerSync's web SDK reliably | All three engines run it under Playwright. What Playwright cannot settle — an iPad starting with no network, Safari's stream delay, storage surviving a week — is checked on the family's devices in the slice, before anything is built on top. If WebKit fails there the plan is reconsidered |
| Someone running their own copy is on a browser nobody tested | The floor stays where Next 16 already puts it and is tried once in Phase 7, the storage mode falls back twice, and a browser that still cannot run the app is told why |
| The data layer's API is shaped by Instant without anyone noticing | One slice runs on PowerSync, end to end, before the other areas are converted |
| Rewriting every screen's data access introduces regressions | Done one area at a time on the live app, each with rewritten tests and David's look, before the backend changes at all |
| The PowerSync implementation of a read differs from the Instant one | The parity suite compares them over the real data, read by read, field by field |
| A redesigned column loses or alters a value | The census resolves every odd value before its constraint exists; conversions are round-trip checked; relations and money are checked from the raw export, independently of the mapping; Instant is kept intact afterwards |
| A rule is translated wrongly and a kid can write what they should not | Behavioral cases for every rule and for hostile uploads, against a real Postgres; the upload route judges by the server's state and writes only listed tables and columns |
| One person's writes are uploaded as another, or a kid is shown a parent's data | A database per person, opened only with that person's session |
| A retried upload undoes newer work | Every uploaded transaction is recorded once, in the transaction that applies it |
| A device goes on writing to Instant after cutover, or loses writes it had not sent | The cutover protocol: every device reports its build and its unsent writes beforehand, writes are frozen, stale clients restart, and Instant's read-only mode stops the rest |
| PowerSync stops and Postgres fills its disk keeping the log for it | The cap on what a replication slot may hold back, and the health report |
| The server's disk is lost | The nightly dump is copied off the machine, and a restore is rehearsed with PowerSync and real clients |
| Both implementations must be kept in step late in the work | The typecheck enforces the shared interface; Phase 7 is kept short |
| The work overruns the deadline | The 31 May 2027 trigger for self-hosting Instant, most of which the rehearsal will already have done |
| PowerSync changes its terms or stops | The data is in plain Postgres and the client libraries are Apache-2.0; released service versions become Apache-2.0 after two years |
| Sync Streams prove immature | PowerSync's older Sync Rules format can express the same partitions |

## Alternatives considered

Recorded so they are not reopened by accident. Checked 11–12 October 2026.

- **A compatibility layer reproducing Instant's query and transaction API on PowerSync.** It would have left the screens untouched and made the job much smaller. Rejected by David on 12 October 2026: the result would be an app permanently shaped by a database it no longer uses.
- **Zero (Rocicorp).** The closest to Instant in feel. Its documentation says offline writes are unsupported ([connection status](https://zero.rocicorp.dev/docs/offline)), which rules it out.
- **Convex.** No official offline sync; its own alpha has an open issue asking whether it is shelved ([issue](https://github.com/get-convex/curvilinear/issues/6)).
- **Electric with TanStack DB.** Workable, but Electric only syncs downward, so the write queue, its persistence and the phone's storage are assembled from separate, younger pieces.
- **Pylon.** The nearest API to Instant, with a migration guide. The repository was under six months old with one contributor ([repository](https://github.com/pylonsync/pylon)) — the same risk this migration exists to escape.
- **Self-hosted Instant.** Kept as the fallback above, not chosen as the destination: nobody has committed to maintaining it after the shutdown.

---

## Appendix A — What has to be carried

One row per entity in `instant.schema.ts` on `a4aed13`, under its Instant name. This is the input to the schema design, not the design: names, types and several structures change, per [the schema](#the-schema). "Link columns" are the relations with a "one" side; † marks one that is also stored as a plain attribute. "Referenced by" is where the entity's name appears in code; an entity read only as a nested relation, such as `messageReactions`, shows fewer places than actually read it.

| Entity | Attributes | JSON columns | Booleans | Date-typed | Link columns (→ target) | Unique | Referenced by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `allowanceEnvelopes` | 7 | `balances` | 1 | — | `familyMemberId` → familyMembers | — | web, mobile, server |
| `allowanceTransactions` | 9 | — | — | — | `destinationEnvelopeId` → allowanceEnvelopes<br>`envelopeId` → allowanceEnvelopes<br>`sourceEnvelopeId` → allowanceEnvelopes | `distributionKey` | web, mobile |
| `announcements` | 9 | — | 1 | — | — | — | web, server |
| `calculatedAllowancePeriods` | 9 | — | 1 | `lastCalculatedAt`, `periodEndDate`, `periodStartDate` | `familyMemberId` → familyMembers † | — | nothing |
| `calendarItems` | 49 | `alarms`, `attendees`, `conferenceData`, `exdates`, `organizer`, `rdates`, `recurrenceLines`, `xProps` | 2 | — | — | `sourceExternalId`, `uid` | web, mobile, server |
| `calendarSyncAccounts` | 19 | `selectedCalendarIds` | — | — | — | — | server |
| `calendarSyncCalendars` | 14 | — | 1 | — | — | — | server |
| `calendarSyncLocks` | 4 | — | — | — | — | `key` | server |
| `calendarSyncRuns` | 17 | `details` | — | — | — | — | server |
| `calendarTags` | 4 | — | — | — | — | `normalizedName` | web, mobile |
| `choreAssignments` | 1 | — | — | — | `familyMemberId` → familyMembers<br>`choreId` → chores (cascade) | — | web |
| `choreCompletions` | 5 | — | 3 | — | `markedById` → familyMembers<br>`choreId` → chores (cascade)<br>`completedById` → familyMembers | — | web, mobile |
| `chores` | 30 | `advanceCompletionLimit`, `allowExtraDays`, `area`, `canCompleteInAdvance`, `canCompletePast`, `difficultyRating`, `dueTimes`, `exdates`, `imageUrl`, `pastCompletionLimit`, `pauseState`, `timingConfig` | 4 | — | — | — | web, mobile, server |
| `contentAttachments` | 15 | `waveformPeaks` | — | — | `announcementId` → announcements<br>`contentQueueItemId` → contentQueueItems<br>`familyRuleVersionId` → familyRuleVersions | — | web |
| `contentCategories` | 6 | — | 1 | — | — | `slug` | web, server |
| `contentQueueItems` | 11 | — | — | — | `categoryId` → contentCategories (cascade)<br>`createdById` → familyMembers | — | web, server |
| `countdownRuns` | 13 | `skippedChoreIds` | — | — | — | — | web, mobile |
| `dashboardConfigs` | 4 | `disabledWidgets`, `widgetOrder`, `widgetSettings` | — | — | `familyMemberId` → familyMembers (one-to-one) | — | web |
| `deviceSessions` | 10 | — | — | — | — | `deviceId` | nothing |
| `exchangeRates` | 5 | — | — | `lastFetchedTimestamp` | — | `pairKey` | web, server |
| `familyDashboardLayouts` | 8 | — | 1 | — | — | `breakpointKey` | web |
| `familyDashboardWidgets` | 9 | `config` | — | — | `layoutId` → familyDashboardLayouts (cascade) | — | web |
| `familyMembers` | 21 | `allowanceConfig`, `photoUrls` | 3 | `allowanceStartDate` | — | — | web, mobile, server |
| `familyRules` | 6 | — | 1 | — | — | — | web |
| `familyRuleVersions` | 5 | — | — | — | `ruleId` → familyRules (cascade)<br>`previousVersionId` → familyRuleVersions (one-to-one) | — | web |
| `gradeTypes` | 11 | `steps` | 1 | — | — | — | web, mobile |
| `historyEventAttachments` | 15 | `waveformPeaks` | — | — | `eventId` → historyEvents | — | web, server |
| `historyEvents` | 16 | `metadata` | — | — | `actorId` → familyMembers<br>`messageId` → messages (one-to-one) † | — | web, mobile |
| `messageAcknowledgements` | 5 | — | — | — | `familyMemberId` → familyMembers †<br>`messageId` → messages † | `ackKey` | server |
| `messageAttachments` | 15 | `waveformPeaks` | — | — | `messageId` → messages | — | web, server |
| `messageReactions` | 5 | — | — | — | `familyMemberId` → familyMembers †<br>`messageId` → messages † | `reactionKey` | server |
| `messages` | 15 | `metadata` | 1 | — | `authorId` → familyMembers<br>`replyToId` → messages<br>`threadId` → messageThreads † | — | web, mobile, server |
| `messageThreadMembers` | 12 | — | 2 | — | `familyMemberId` → familyMembers †<br>`threadId` → messageThreads † | `membershipKey` | web, mobile, server |
| `messageThreads` | 15 | — | 1 | — | — | `threadKey` | web, mobile, server |
| `pushDevices` | 5 | — | 1 | — | `familyMemberId` → familyMembers † | `token` | server |
| `routineMarkerStatuses` | 7 | — | — | — | — | `key` | web, mobile |
| `routines` | 4 | — | — | — | — | — | web, mobile |
| `routineSteps` | 1 | — | — | — | `choreId` → chores (cascade)<br>`routineId` → routines (cascade) | — | web, mobile |
| `settings` | 2 | — | — | — | — | — | web, mobile, server |
| `shortcutTokens` | 9 | — | — | — | — | `tokenHash` | server |
| `taskAttachments` | 15 | `waveformPeaks` | — | `createdAt`, `updatedAt` | `taskId` → tasks (cascade) | — | web, mobile, server |
| `taskResponseFields` | 8 | — | 1 | — | `taskId` → tasks (cascade) | — | web, mobile |
| `taskResponseFieldValues` | 8 | — | — | — | `fieldId` → taskResponseFields (cascade)<br>`updateId` → taskUpdates (cascade) | — | web, server |
| `tasks` | 19 | — | 5 | `completedAt`, `createdAt`, `updatedAt` | `parentTaskId` → tasks<br>`taskSeriesId` → taskSeries | — | web, mobile |
| `taskSeries` | 15 | — | 1 | `breakStartDate`, `createdAt`, `plannedEndDate`, `startDate`, `targetEndDate`, `updatedAt` | `familyMemberId` → familyMembers<br>`scheduledActivityId` → chores | — | web, mobile |
| `taskUpdateAttachments` | 15 | `waveformPeaks` | — | — | `updateId` → taskUpdates (cascade) | — | web, server |
| `taskUpdates` | 11 | — | 2 | — | `actorId` → familyMembers<br>`affectedPersonId` → familyMembers<br>`gradeTypeId` → gradeTypes<br>`replyToId` → taskUpdates<br>`taskId` → tasks (cascade) | — | web |
| `timeOfDayDefinitions` | 3 | — | — | — | — | — | nothing |
| `unitDefinitions` | 7 | — | 2 | — | — | `code` | web, mobile |

The five many-to-many links, which become join tables:

| Link | Between |
| --- | --- |
| `calendarItemsPertainsTo` | `calendarItems.pertainsTo` ↔ `familyMembers.calendarItems` |
| `calendarItemsTags` | `calendarItems.tags` ↔ `calendarTags.calendarItems` |
| `familyMembersAffectedHistoryEvents` | `familyMembers.affectedHistoryEvents` ↔ `historyEvents.affectedFamilyMembers` |
| `familyMembersAssignedChores` | `familyMembers.assignedChores` ↔ `chores.assignees` |
| `tasksPrerequisites` | `tasks.prerequisites` ↔ `tasks.subsequentTasks` |

## Appendix B — The write rules today

`instant.perms.ts` on `a4aed13`, grouped, under Instant's names. The write policy starts from these, on the new tables and columns; [the write rules](#the-write-rules) lists the four places where it is deliberately stricter. "Family" means any signed-in principal, parent or kid.

**Family reads, parents write** (23): `announcements`, `calculatedAllowancePeriods`, `calendarItems`, `calendarSyncCalendars`, `calendarTags`, `choreAssignments`, `chores`, `contentAttachments`, `contentCategories`, `contentQueueItems`, `deviceSessions`, `exchangeRates`, `familyDashboardLayouts`, `familyDashboardWidgets`, `familyRules`, `gradeTypes`, `routineMarkerStatuses`, `routines`, `routineSteps`, `settings`, `taskSeries`, `timeOfDayDefinitions`, `unitDefinitions`. `calendarSyncCalendars` stops syncing, so its rule becomes "server only"; `calculatedAllowancePeriods`, `deviceSessions` and `timeOfDayDefinitions` are not carried.

**Family reads and writes** (6): `dashboardConfigs`, `taskAttachments`, `taskResponseFieldValues`, `tasks`, `taskUpdateAttachments`, `taskUpdates`.

**Append-only**: `familyRuleVersions` — a parent may insert; nobody updates or deletes. `historyEventAttachments` — family may insert; nobody updates or deletes.

**`taskResponseFields`**: parents insert, update and delete. The link rule that lets family attach values is covered by `taskResponseFieldValues` being family-writable.

**Server only, no device access**: `calendarSyncAccounts`, `calendarSyncLocks`, `calendarSyncRuns`, `pushDevices`, `shortcutTokens`.

**Messaging, read by membership, written only by the server**: `messageThreads`, `messageThreadMembers`, `messages`, `messageAttachments`, `messageReactions`, `messageAcknowledgements`. Every client write is refused today and stays refused.

**Rules that depend on who you are:**

| Entity | Parent | Kid |
| --- | --- | --- |
| `familyMembers` | Insert, update, delete | Update their own row, and only `lastDisplayCurrency`, `viewShowChoreDescriptions`, `viewShowTaskDetails`, `messageQuietHoursEnabled`, `messageQuietHoursStart`, `messageQuietHoursEnd`, `messageDigestMode`, `messageDigestWindowMinutes` |
| `allowanceEnvelopes` | Insert, update, delete | Update an envelope they own, and only `name`, `description`, `goalAmount`, `goalCurrency`, `isDefault` |
| `choreCompletions` | Insert, update, delete | Insert with `allowanceAwarded` false. Update a completion they completed, and only `completed`, `notDone`, `dateCompleted`. The completer and the marker may only be set to themselves |
| `countdownRuns` | Insert, update, delete | Insert a run whose `familyMemberId` is theirs. Update their own run, and only `routineId`, `status`, `currentChoreId`, `stepStartedAt`, `stepExtensionSecs`, `stepExtensionCount`, `skippedChoreIds`, `lastInteractionAt`, `startedAt`, `stoppedAt`, `stoppedReason` |
| `historyEvents` | Insert | Insert an event whose actor is themselves. Nobody updates or deletes |
| `allowanceTransactions` | Insert with `createdBy` equal to their principal; delete | Insert with `createdBy` equal to their principal. Nobody updates |

A kid session with no family member id — the shared kid principal — fails every "their own" test, as it does today.

**What changes at cutover.** The `allowanceTransactions` row goes: no device inserts or deletes a ledger row. On an envelope a device changes only the name, description and goal — a parent on any envelope, a kid on their own — and no longer creates or deletes one or writes a balance ([money](#money-is-written-only-by-the-server)). Which envelope is the default moves from `isDefault` on the envelope to a column on the member, which a parent may set for anyone and a kid for themselves, as each may today. And no update, by a parent or a kid, changes who completed a completion that stands.

Instant checks a `link` separately from the row it joins; in a relational schema the link is a column on a row, so each link rule becomes a rule on the value written to that column. The column-by-column table is produced in Phase 5, with a behavioral case for every cell.
