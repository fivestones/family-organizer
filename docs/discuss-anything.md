# Discuss anything

**Date:** Monday, December 28, 2026
**Status:** Approved by David. Phases 1 and 2 are built and on st.dat.im. Chores and calendar events, which are part of phase 6, are built and on neither site. What was built, and what is left to look at, is in [the log](#implementation-log). [Scope 8](../roadmap.md#scope-8--discuss-anything) of the roadmap.
**Replaces:** the separate thread behind each "Discuss this" button, and the notes and feedback inside tasks.

Any message can point at anything in the app: a task, one day's chore, a calendar event, a house rule, a month. You can see what has been said about a thing from the thing itself, and filter a conversation down to it. What is said about a task, and what is handed in for it, become one stream.

This is for the PowerSync app, on the web and the phone. Dana and Sam are the parents in the examples, and Eli and Fay the children.

**The drawings** are in [discuss-anything/](discuss-anything/), with invented names: [a task as one stream](discuss-anything/task.html), [the filter](discuss-anything/filter.html), [people coming and going](discuss-anything/people-come-and-go.html) and [choosing what someone brought in sees](discuss-anything/bring-someone-in.html). David approved the first two as drawn. The last two follow what he asked for on December 28, and he has not yet said whether they are right. Download one and open it in a browser. Where a drawing and this document differ, this document is right.

---

## The idea

**Connection comes first.** This is David's founding principle for the whole app. A family talks, works things out together and is in each other's business, and the app should make that easy. It doesn't steer anyone away from sharing, and it doesn't guard one family member from another unless David asks for it. A message still goes only to the people it is sent to.

1. **A conversation is who. A pointer is what.** A message goes to the people in a conversation, and may point at one thing in the app. No conversation is made just because there is a new thing to talk about.
2. **Pointing at something never shares the conversation.** Someone looking at the same thing sees only what was said in conversations they are in.
3. **Words are messages. Hand-ins, status changes and grades are things that happened to the task.** Both show in one stream on the task.
4. **The real thing is always close.** It opens beside the chat, can be used there, and leads to its own page and back.

## What is wrong today

- "Discuss this" opens a separate thread for a whole page or a task series, away from the conversations the family really has. A single chore, task or event has no way to be discussed.
- Tasks have a second place to talk, inside the task. A parent's feedback goes there, the child can't answer it, and nobody gets a notice of it.
- Every hand-in, answer, note and grade is sent to every device in the family. So is the history, which repeats the notes and the grades.
- A child can approve their own work: on the web, More offers Done on work that is waiting for review. The server takes an approval or a grade from anyone in the family.

---

## Decisions

### What David decided

December 27 and 28, 2026.

1. No thread for each thing. A message carries a pointer, drawn like a reply.
2. The thing opens beside the chat, or as a sheet on the phone. It can be viewed, played and edited there.
3. "Go to it" opens its page and flashes it, **with a way back**.
4. A reply keeps the pointer if you have just seen the message, even when it was sent days ago. A later message must be easy to reconnect. Taking the pointer off says nothing in the chat.
5. Filters go up from one thing to everything of its kind. Where there is more than one way up, each has its own line.
6. An "Include everything in it" switch, which starts on.
7. The page-level "Discuss this" buttons stay, for the calendar as a whole or all task series.
8. A day, a week, a month and a year can be pointed at. Nepali months and years are a second date line, on a device whose calendar shows Nepali dates.
9. What is on the dashboard can be discussed as one thing or as its kind: today's person or people of the day, one rule or the house rules.
10. Tasks have one stream. Old notes and feedback move into it with their dates.
11. Siblings see a task's status. They don't see hand-ins, grades or feedback until someone [brings them in](#people-come-and-go) on it. Work handed in after that isn't shared with them either, unless they are brought in again.
12. A hand-in shows in the chat as one small gray line. The hand-in itself stays on the task.
13. Bringing someone in goes on in a conversation of everyone involved, about that thing. The rest of the first conversation stays private. This is separate from adding people to a group, which shares a whole conversation.
14. Whoever is brought in sees **everything said about it**, or **only what comes next**. There is no picking of single messages. What comes along is only from the conversation it is done in, with what was brought into that one before. They are the same messages, not copies.
15. **Anyone can bring in anyone with everything said about it, a child a sibling too:** messages, hand-ins, grades and feedback. All four are on at first, and any of them can be turned off.
16. A child whose name is picked, without logging in, can mark tasks and hand in work, and must log in to read feedback or messages. Those are the defaults. A parent can change each in Settings.
17. The old "Discuss this" conversations are kept, with their people and messages. Each message points at the page or series it was about.
18. "I'm stuck until you answer", and putting a good answer into a task's instructions.
19. **People come and go, as around a kitchen table.** Anyone can be brought in, anyone can leave, and any of them can go on without the others, keeping all that was said. Someone who is left out isn't told. They just don't get what comes next, unless they are brought back or write again.
20. **Someone who comes back can be filled in, or not.** It makes no difference whether they were brought back or just wrote something. They don't see what they missed until someone who has it chooses to fill them in, and anyone who has it can.
21. **Feedback is no special case.** It goes where the task is being discussed, like any other message, and the parent can change who gets it.
22. Later: [pointing at part of a thing](#7-later-part-of-a-thing), and [turning a message into a task or an event](#8-later-a-message-into-a-task-or-an-event).

### Filled in here

David has not decided these. They are what this document needed to be complete. Say so if one is wrong.

| | Choice | Why |
| --- | --- | --- |
| A | **Everyone in it sees "Sam filled Dana in",** Dana too. | The others know what Dana has now read, and nobody fills Dana in twice. |
| B | **Once work has been handed in for review, only a parent can mark the task done.** Only a parent can send it back or grade it. The server refuses these from anyone else. A task that was never handed in can still be marked done by a child. | Today a child can approve their own work. Without "once", they could take it back and then mark it done. |
| C | **The same people keep one conversation.** Bringing Sam in on a second task uses the conversation the three already have. | A conversation is who. Otherwise there would be one for each task again. |
| D | **Handing in, approving and grading never start a conversation.** Only words do, and words are needed only to ask for changes. | David asked for this to be possible. Most work needs no discussion. |
| E | **Every parent sees, on the task, the words said with a hand-in, an approval or a request for changes,** without turning on "Show conversations I'm not in". | Both parents see all feedback today. |
| F | **Old notes go into one conversation for each child, with all the parents.** It starts in the archive, with nothing unread. | A message has to be in some conversation, and these are the people it concerned. |
| G | **"Just seen" is 30 minutes.** | It is one constant, easy to change. |
| H | **Its author, or a parent in the conversation, can change what a sent message is about, at any time.** | It files the message. The words stay as they were. |
| I | **What Settings allows without a login covers every child,** those with a PIN too. | Nothing proves who picked a name. The setting says this. |
| J | **Old "Discuss this" conversations become ordinary groups.** Opening the page no longer joins you to one. | It is what keeps their people as they are. |
| K | **"Noted", on a late task, becomes "Quiet until…".** | "Note" meant three things. |
| L | **One label everywhere: "Discuss this".** The phone's "Discussion" buttons change to it. | It is the one the family knows. |
| M | **When someone leaves by themselves, the others see "Sam left".** | At the table they would see it. Otherwise someone waits for an answer. |
| N | **You can share what you can see.** It is the one rule for parents and children. So once Fay has been shown Eli's work, she can show it to another sibling. | It is what she could do by holding up her screen. |

---

## Pointing at something

**From the thing.** Everything in [the list](#what-can-be-pointed-at) has "Discuss this" in its details or its menu. A row in a list gets nothing new until there are messages about it. Then it shows a small bubble with how many of them this person can see.

**From a conversation.** The + button has "Something in the app". It opens with what was talked about lately in this conversation and what is on today, and a search over names.

**In the chat.** The pointer is a small label at the top of the message, like a quoted reply: the thing's name, and under it where it belongs and how it stands ("Biology · Needs review"). It is live, so it shows the thing as it is now. Messages in a row about the same thing share one label.

- A thing that has been deleted keeps its name, with "Deleted", and doesn't open.
- A thing this person may not see shows its name and doesn't open. Pointing at something shares its name with the people in the conversation, and nothing else about it.

**A reply is a pointer to a message.** It can be both: a reply quotes the message and is about whatever that message was about.

### When the next message keeps the pointer

The box for writing shows what the message will be about, with an × to take it off. It starts with, in this order:

1. The thing the message being replied to is about.
2. The one thing, if everything in this conversation is about one thing.
3. What the last message was about, if this person first saw it, or wrote it, in the last 30 minutes.
4. Nothing. The things talked about lately are offered as small buttons above the box, and one tap points at one.

If several things were asked about while the person was away, rule 3 doesn't choose between them. They are all offered, and the person taps the one being answered. "First saw" goes by when the message was unread on opening the conversation, not by when it was sent.

A message with its pointer taken off is an ordinary message. The chat says nothing about it.

**Afterward.** Hold a sent message, or open its menu, and choose "This is about…" to point it at something, at something else, or at nothing. It isn't marked as edited. The words that came with a hand-in or with feedback keep their pointer.

## Beside the chat, and going to it

**Tapping the label opens the real thing** in a panel beside the conversation, or in a sheet on the phone. It is the same details view the thing has on its own page, with the same rights: a parent can edit the event there, and a child who can't, can't. Pictures, PDFs and recordings open in it.

**"Open in Biology"**, "Show on the calendar" and so on go to the thing's own page, scroll to it and flash it once.

**The way back** is a small button that stays at the bottom of that page: "Back to Eli". It returns to the same place in the conversation, with the same filter and whatever was half written. The browser's Back does the same. It goes away once the person moves on to another page.

**From the thing to the chat.** Tapping a message on the thing opens its conversation at that message, flashes it, and has the same way back.

## On the thing

Its messages show under its details, oldest first, from **every conversation this person is in**.

- When the people change from one message to the next, a small line says who they are now: "You and Sam".
- Where a message without a pointer was written between two about this thing, a line says "1 message in between". It opens in place.
- A parent who isn't in a conversation sees its messages only with "Show conversations I'm not in" on, as in Messages. [Words said with a hand-in or a decision](#who-sees-what) are the exception.

**Who it goes to** is [the row of faces](#people-come-and-go) over the box. It starts with the people this thing was last discussed with. The first time, no face is on, and one tap picks each.

**A page or another big thing** works the same way. "Discuss this" on the calendar opens a panel with messages about the calendar as a whole, and "Include everything in it" adds those about any event on it.

---

## The filter

It opens from the funnel at the top of a conversation, or by holding a pointer's label. The drawing is [filter.html](discuss-anything/filter.html).

**Each way up is its own line**, and every step on it can be tapped. For today's turn at the dishwasher:

| Line | Steps |
| --- | --- |
| Just this | Empty the dishwasher, today |
| Chore | Every time › All chores |
| Routine | After dinner › All routines |
| Date | Today › This week › December › 2026 |
| Nepali date | Today › पुष › २०८३ |
| Everything | Anything in the app › All messages |

Each step says how many messages it would show.

- **Include everything in it** starts on. Off, only messages about that step itself are shown: about the calendar, and not about soccer.
- **From** narrows it to one person's messages.
- **Only these / In the conversation.** The first lists the matches alone. The second keeps the whole conversation and steps through them with up and down arrows: "2 of 5".
- Opened with nothing chosen, it offers the things talked about most lately in this conversation, and the kinds: Task series, Chores, Routines, Calendar, Money, Dates, House rules, History and so on.

### Dates

- A message is under a date because of **what it is about**, not when it was sent. A question about Saturday's soccer is under Saturday.
- A week starts on Sunday, as on the calendar.
- From a day, the line shows that day's own month. A week that is in two months has a line for each, and a message about that week counts in both. This week, December 27 to January 2, is in December 2026 and January 2027.
- The Nepali line has no weeks. Its names are the ones the calendar uses. It shows on a device whose calendar shows Nepali dates (`showBsCalendar` on the web, `showBs` on the phone).
- A message about Poush itself is under Poush and 2083, and not under December, since each month covers part of the other. A message about a day is under both.
- A Nepali month is kept as its year and number, never as the dates it covers. Months count from 1, as in an event's `nepali_start`: Poush is 09. (`NepaliDay.month` in the code counts from 0.) The app [corrects month lengths](powersync-migration.md#nepali-dates-that-stay-right) as calendars are published.

## What can be pointed at

An **address** is how a pointer names a thing. "Ways up" are the filter's lines, besides the last.

| Thing | Address | Ways up |
| --- | --- | --- |
| Hand-in | `hand_in:<task update>` | its task |
| File on a task | `task_file:<id>` | its task |
| Task | `task:<id>` | the heading it is under › its series › all task series |
| Task series | `series:<id>` | all task series |
| A chore on a day | `chore_on:<chore>.<day>` | every time › all chores; each routine it is in › all routines; the day |
| Chore | `chore:<id>` | all chores; each routine it is in › all routines |
| Routine | `routine:<id>` | all routines |
| Countdown run | `run:<id>` | all countdowns; the day |
| Time off | `time_off:<id>` | all time off |
| One date of a repeating event | `event_on:<event>.<date>` | every time › the calendar; the day |
| Event | `event:<id>` | the calendar; its day, if it happens once |
| Transaction | `transaction:<id>` | its envelope › that person's money › all money. A transfer has a line for each envelope |
| Allowance payout | `payout:<settlement>` | that person's money › all money |
| Envelope, with its savings goal | `envelope:<id>` | that person's money › all money |
| Someone's money | `money_of:<member>` | all money |
| Announcement | `announcement:<id>` | all announcements |
| What a queue is showing: today's person, this week's song | `queue_item:<id>` | its queue; the day, week or month it is up for |
| Queue: people of the day, songs | `queue:<id>` | |
| House rule | `rule:<id>` | house rules |
| History entry | `history:<id>` | what it happened to, and that thing's own lines; all history |
| File in Files | `file:<name>` | all files |
| Day | `day:2026-12-28` | this week › December › 2026; पुष › २०८३ |
| Week | `week:2026-12-27` | its month or months › the year |
| Month, year | `month:2026-12`, `year:2026` | the year |
| Nepali month, year | `nepali_month:2083-09`, `nepali_year:2083` | the year |
| A whole page or kind | `all:tasks`, `all:chores`, `all:routines`, `all:countdowns`, `all:time_off`, `all:calendar`, `all:money`, `all:announcements`, `all:rules`, `all:history`, `all:files` | |

- The dashboard has nothing of its own to point at. Its widgets show chores, events, rules, queues and balances, and those are what is pointed at.
- One changed date of a repeating event is stored as an event of its own. Its address is still that of its date.
- Changing "this and following" splits an event in two, as on the calendar. Messages stay with the part they were about.

**Where "go to it" leads.** Every page takes `?at=<address>`, scrolls to it and flashes it. The phone's screens take the same value. Almost none can today: `/tasks` takes a person, a day and a chore, `/history` takes a person, a kind and a series, and the calendar, the money page and the series page take nothing. **A child has no web page that shows a whole series**, because the series page is only for parents. Give children a read-only one, as the phone has.

---

## A task as one stream

The drawing is [task.html](discuss-anything/task.html). Under the task's title, instructions and what it asks for is one stream, by date:

- **messages** about the task, its hand-ins and its files;
- **hand-ins**, each a numbered card with its answers, files and outcome: Waiting for review, Changes requested, or Approved with its grade;
- **small lines** for the rest: "Eli started this", "Eli was stuck until you answered", "Dana brought this back for Tuesday".

### Handing in

"Hand in" opens the boxes for what the task asks for, filled with [the latest answers](../packages/data/src/tasks/answers.ts), as now. Required ones have to be there. Files added while handing in belong to the hand-in. What is written along with it is a message about that hand-in.

That message goes to the conversation, with the child and a parent in it, where the task was last discussed. If there is none, it goes to the child's conversation with all the parents, which is the direct one when there is one parent. Handing in never stops to ask.

**Handing in needs no conversation.** With nothing written along with it, no message is sent anywhere. The hand-in is on the task, every parent gets a notice, and it waits on To Review. Approving and grading are the same: the child gets a notice, and sees the outcome on the card. So a parent can go down To Review and grade ten things without opening a chat.

A parent can hand in for a child, as now. The card says "Handed in by Dana".

### Approving, sending back and grading

These are on the hand-in's card, for parents.

- **Approve** marks the task done, with or without a grade.
- **Request changes** needs a few words: "Say what should change first". They become a message about that hand-in, and the task goes back to In progress.
- A grade can be added or changed later.

Feedback is a message like any other. It goes to the conversation, with the child in it, where the task was last discussed, and to the direct one between parent and child if there is none. The faces over the box show who that is, siblings included, and one tap changes it.

Hand-ins, outcomes and grades are permanent. A message can be edited for five minutes, as now.

### "I'm stuck until you answer"

A child who asks about a task can turn this on. The question is sent, the task becomes Blocked, and the others in the conversation are told.

- **It waits on them** until someone else in the conversation writes about the task. "Waiting on you" is a list in Messages, and a second group on [To Review](#notices-and-the-count).
- **Once answered,** the child sees "Back to work" on the answer. It puts the task back In progress.
- If the task leaves Blocked some other way, the question stops waiting.

### Small lines in the chat

A conversation in which the task has already been mentioned shows a gray line when work is handed in, handed in again, approved or graded: "Eli handed in Lab report: onion cells". Tapping it opens the hand-in. Being sent back comes with words, so it is a message.

The lines are drawn from the task's own record and are **not stored as messages**. They make nothing unread and don't move the conversation up the list. Someone who may not see the hand-in doesn't get the line.

### Keeping an answer

A parent can choose "Add to the instructions" on any message about a task. Its words go at the end of the task's instructions, with who said it and when. The dialog says that everyone who sees the task will see it.

### Notices, and the count

- **Every parent** is told when work is handed in, unless it was that parent who did it, and those asked are told when someone is stuck. **The child** is told when work is approved, graded or sent back.
- These go by each person's own quiet hours and digest, like messages. If words came with it, there is one notice and not two.
- As with messages, a device tells of them only while the app is running. [Notices with the app closed](../roadmap.md#77-the-app-built-new-on-powersync) are their own item.
- **A count** on the Chores group in the web's navigation and on the phone's Tasks tab says how many hand-ins wait for review and how many questions wait on this parent. It leads to To Review. This finishes [the badge left open in Scope 5](../roadmap.md#scope-5--promoted-audit-ideas).

### Who sees what

| | The child whose work it is | Every parent | A sibling | A sibling brought in, with everything on |
| --- | --- | --- | --- | --- |
| The task, its instructions, its status | yes | yes | yes | yes |
| Hand-ins, with their answers and files | yes | yes | no | those there were then |
| Grades | yes | yes | no | those on these hand-ins |
| Words said with a hand-in, an approval or a request for changes | yes | yes | no | those they were brought in on |
| Other messages about it | in their conversations | in their conversations, and others with the switch on | in their conversations | those, and what they were brought in on |

Whoever hands something in for someone else also sees what they handed in. The task drawing shows a sibling only the title and status. The instructions stay visible to everyone, as today.

**This is kept by what is sent to a device, not by what a screen shows.** Nothing in the "no" cells may be in that person's local database.

### Everything tasks do now, and where it goes

Nothing in this list may be lost.

| Today | Here |
| --- | --- |
| A note on an update | A message about the task |
| Files and voice notes on an update | Files on the message, or on the hand-in if they came with one |
| Changing the status, with or without a note | "Mark as…" beside the box, or the row's own buttons. A small line in the stream |
| Answers to what a parent asked for, some of them required | The hand-in card, with the same boxes and rules |
| Answers saved one at a time, before handing in | The same. They show to the child and the parents as "Not handed in yet" |
| Half-written answers kept in the browser for a week | The same |
| A parent hands in for a child | The same |
| Feedback on one hand-in | A message about that hand-in, which the child can answer |
| Approve, grade, one-tap approve in To Review | The same, on the card and in To Review |
| A provisional grade | The same |
| Bringing a task back now, or on its next day | The same |
| "Noted", which quiets a late task | The same, called "Quiet until…" |
| Lateness, bins, bringing tomorrow's tasks forward | The same |
| Checking off a chore waits for required answers | The same, on every device |
| Task history, and the History page | The stream, and the History page |
| Work done offline goes by itself later | The same, words included |

---

## People come and go

It works like homework at the kitchen table. Sam is helping Eli, and neither of them can work it out. Sam calls Dana in from the next room. Now all three talk about it. Then Sam leaves, and Dana and Eli go on, or the other two go on without Dana. The app does one thing the table can't: when Dana comes in, everything said so far is there to read.

The drawing is [people-come-and-go.html](discuss-anything/people-come-and-go.html). It works: choose who you are, tap faces, and watch what someone else sees.

### The row of faces

It is over the message box whenever the message is about something, on the thing itself and in a conversation. A face that is on gets the next message. The people talked with most lately are in the row, and the rest are behind a +.

- **Tap a face to bring someone in.** A line under the row says what they will see: "Everything said about it", which is chosen at first, or "Only from here on". Then send a message, or press "Just bring Dana in". Everyone in it sees "Sam brought Dana in", and Dana gets a notice.
- **Tap a face off to go on without someone.** It counts from the next message. That person isn't told, and no line says it. Their screen just stops where it was. For the others, the next message has "You and Eli" above it.
- **Leave** takes you out yourself. The others see "Sam left". Your screen says "You left. Write to come back."
- **Someone who is out can always write again.** It goes to the people they last talked with about it, and with that they are back. A person who was left out without knowing it can ask how it went, as if walking back into the kitchen.
- **Bringing someone back** offers "Fill Fay in on 3 missed messages". It is off at first.

Anyone in it can do each of these, for anyone, and nobody has to be a parent. A parent who is out can still look, with "Show conversations I'm not in".

A thing nobody has talked about works the same way. Eli can open his graded report, tap Fay, and press "Just bring Fay in".

### Filling someone in

Sam and Eli went on without Dana, and now Dana writes something. That brings Dana back, though Dana hasn't seen what was said meanwhile. Under Dana's message, Sam and Eli each see a small line: **"Dana hasn't seen 3 messages"**, with a button, **"Fill Dana in"**. Dana doesn't see that line.

- **Anyone who has the messages can do it,** with one tap. The messages then show on Dana's screen where they belong, with their own dates, and everyone in it sees "Sam filled Dana in".
- **Or nobody does.** The line doesn't ask again, and it stays under that message, so it can still be done next week. Once Dana has been filled in, it goes away for everyone.
- Tapping "3 messages" marks which ones they are.
- Each person's line counts what they have themselves and Dana doesn't, and that is what they share.
- For a sibling, it covers what bringing them in would: hand-ins and grades too, with "Choose what they see" there as well.
- The same line stands wherever someone comes in without having seen everything: under "Sam brought Dana in", when that was "Only from here on" or when nobody filled Dana in at the time.
- **It counts only what was said by going on without them.** If Dana and Sam talk about Eli's problem in a chat of their own that didn't come out of this discussion, Eli's next message doesn't offer it.

### Where the messages are

**On the thing, it is one stream.** Nothing moves when people come and go.

**In Messages, a conversation is still who.** When the people change, the discussion goes on in the conversation those people have: the direct one for two, a group of theirs that nobody has named, or a new one. So going back to just Eli goes on in your ongoing chat with him.

- A line there says where it came from: "Sam brought you in on Fractions, problem 6", or "Going on about Fractions, problem 6". What was said before stands above that line, with its own dates. It is open for someone who hasn't seen it, and folded to "8 earlier messages" for someone who has.
- Each person's fold counts what that person can see. It never says that there is more.
- Only what is about the thing comes along. The rest of the conversation stays where it is.
- They are the same messages. If one is reworded or taken down, or gets a reaction, that shows everywhere. A quoted message that didn't come along isn't shown.

### What comes along

**Everything said about it** is every message about the thing, or anything in it, in the conversation this is done in, with files, and with what was brought into that one before. For a task, a heading or a series, a sibling also gets the hand-ins and grades there are.

- Messages without a pointer don't come along, and nor does anything said about it in another conversation. What Dana and Sam said to each other about the task isn't shown to Eli by bringing Sam in.
- **You can share what you can see,** and nothing else.

**"Choose what they see"** opens a sheet with a switch for each of the four, how many there are of each, and what the person will see, one by one. The drawing is [bring-someone-in.html](discuss-anything/bring-someone-in.html).

| Switch | What comes along |
| --- | --- |
| Hand-ins | Each hand-in with its answers and files, and what the child wrote with it |
| Grades | The grade on each hand-in. With Hand-ins off, only which hand-in it was, how it came out and the grade |
| Feedback | What a parent said about a hand-in |
| Messages | Everything else said about it, a child's answers to feedback too |

- All four start on. A switch with nothing behind it isn't shown. A chore or an event has only messages, so it has no switches.
- Turning the last one off is the same as "Only from here on", and picks that.
- There are none when only a parent is brought in. Every parent already sees the hand-ins, grades and feedback.
- With Feedback on and Hand-ins off, the feedback is still marked "Hand-in 1", and tapping it opens nothing.
- **What comes along is shared with the person,** not with the conversation. Someone who is added to it later doesn't get it.
- Hand-ins and grades show as the usual [small lines](#small-lines-in-the-chat), and in full on the task. They don't show in History. One that was shared stays up to date: a grade given to it later shows too, if Grades was on.
- Bringing someone in again adds what is new. What a person has been shown stays theirs, though a message can still be taken down.

---

## Without logging in

When nobody is logged in, a child can [pick their name](chore-walkthroughs/large-families/implementation-plan.md#9-checking-off-chores-with-nobody-logged-in) to check off chores. **Settings gets a "Without logging in" panel**, for parents, with what else a picked name can do:

| Switch | At first |
| --- | --- |
| Mark tasks: start, finish, skip | On |
| Hand in work | On |
| Read hand-ins, grades and feedback | Off |
| Read and send messages, feedback included | Off |

Above them it says: "No PIN is asked for when someone picks a name. Whatever you turn on, anyone at that device can do as any child."

- **Checking off chores** isn't in the list. It stays as it is.
- **A parent's name** gives none of the last two, whatever is set, and never approving or grading.
- **Something switched off** asks for a login where it would have been: "Eli, log in to see your feedback". A child without a PIN logs in with one tap.
- **With reading off,** a hand-in leaves the device once it is sent. The task says "Needs review". If changes were asked for, the answer boxes start empty and say "Log in to go on from what you handed in".
- **What is written with a hand-in** may be sent whenever handing in is allowed. The server puts it in the child's conversation with a parent, by [the usual rule](#handing-in).
- **A message sent this way** says so in its details: "Sent without logging in".
- **Turning reading off** takes what was sent back off each device within ten minutes of its next connection, which is how long a sync token lasts.

---

## How it is built

### Addresses and ways up

A new area of the data layer, `packages/data/src/things/`, used by the web, the phone and the server:

- `address.ts` reads and writes addresses, and refuses what isn't one.
- `ways-up.ts` gives a thing's lines from rows it is handed. It is a pure function, and the only place that knows the table above. A test walks every kind.
- `describe.ts` gives a thing's name, where it belongs and how it stands, in words.
- `about.ts` reads messages about a thing, with or without everything in it, and the counts for a list of rows in one query.

Each platform has one map from a kind to the view it opens and the page it is on.

### Stored

```sql
ALTER TABLE messages
    -- What it is about, as an address. A thing may be deleted and the message stays, so this is not a foreign key.
    ADD COLUMN about            text,
    -- What the thing was called and what it was in when this was written, for once it is gone.
    ADD COLUMN about_name       text,
    ADD COLUMN about_within     text[] NOT NULL DEFAULT '{}',
    -- The hand-in, approval or request for changes that these words came with.
    ADD COLUMN said_with        uuid REFERENCES task_updates (id) ON DELETE SET NULL,
    ADD COLUMN waits_for_answer boolean NOT NULL DEFAULT false,
    ADD COLUMN without_login    boolean NOT NULL DEFAULT false;

-- A message that someone may see without being in its conversation, because they were brought in on what it is about.
CREATE TABLE message_shares (
    message_id       uuid NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    family_member_id uuid NOT NULL REFERENCES family_members (id) ON DELETE CASCADE,
    -- Who was in its conversation when it was sent. Their device isn't sent that conversation, and shows the names.
    said_to          uuid[] NOT NULL,
    -- The line that says who brought them in. The message stands above it.
    line_id          uuid REFERENCES messages (id) ON DELETE SET NULL,
    brought_by       uuid REFERENCES family_members (id) ON DELETE SET NULL,
    brought_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (message_id, family_member_id)
);

-- A grade is a row of its own, because a device is sent a whole row or none of it, and may be sent a hand-in without its
-- grade. These columns leave task_updates.
CREATE TABLE task_grades (
    -- The task update that gave it.
    id             uuid PRIMARY KEY REFERENCES task_updates (id) ON DELETE CASCADE,
    hand_in_id     uuid REFERENCES task_updates (id) ON DELETE CASCADE,
    grade_type_id  uuid REFERENCES grade_types (id) ON DELETE SET NULL,
    numeric_value  double precision,
    display_value  text,
    is_provisional boolean NOT NULL DEFAULT false
);

-- A hand-in that one sibling may see, because someone brought them in on it.
CREATE TABLE hand_in_shares (
    hand_in_id       uuid NOT NULL REFERENCES task_updates (id) ON DELETE CASCADE,
    family_member_id uuid NOT NULL REFERENCES family_members (id) ON DELETE CASCADE,
    shows_work       boolean NOT NULL,
    shows_grade      boolean NOT NULL,
    line_id          uuid REFERENCES messages (id) ON DELETE SET NULL,
    brought_by       uuid REFERENCES family_members (id) ON DELETE SET NULL,
    brought_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (hand_in_id, family_member_id),
    CHECK (shows_work OR shows_grade)
);

-- Which of the things a task asks for have been answered, without the answers. Everyone is sent this, since anyone may
-- check off the chore.
ALTER TABLE tasks ADD COLUMN answered_field_ids uuid[] NOT NULL DEFAULT '{}';

-- An entry that holds words, a grade or a file of someone's work.
ALTER TABLE history_events ADD COLUMN is_private boolean NOT NULL DEFAULT false;
```

- A thing's lines are worked out from the thing as it is now. `about_within` is only for one that has been deleted. The device sends it with the name, and the server checks its form and length.
- `task_updates` stays as the record of what happened to a task: moves, hand-ins and outcomes. Its `note` and its grade columns go once they have moved. An outcome always names its hand-in in `reply_to_id`.
- `message_threads` loses `linked_domain`, `linked_entity_id` and the `linked` type.
- Task history entries no longer copy the words, which are now a message a parent can take down.
- Each conversation a discussion goes on in has a line, stored as a system message, with the thing and the conversation it came from. The earlier messages above it are worked out on each device from what that device has. Nothing is stored about who was left out.
- `withoutLogin` joins the settings, with the defaults above.

### What reaches a device

In [sync-config.yaml](../powersync/sync-config.yaml):

- **`task_updates`, `task_update_attachments` and `task_response_field_values` leave the `family` stream.** A parent is sent them all. Anyone else is sent those of their own work (`affected_person_id`) and those they made (`actor_id`).
- **Grades** go to parents, and to the child whose work it is.
- **A hand-in a sibling was brought in on** is sent to that sibling by `hand_in_shares`: the hand-in and its outcomes, its answers and files where `shows_work` is true, and its grades where `shows_grade` is.
- **Messages someone was brought in on** are sent to that person by `message_shares`, with their files, reactions and acknowledgements. The conversation they are from is not, since its row holds the start of its latest message.
- **Who else a message or a hand-in was shared with** goes to everyone who has it, so that their device can tell who hasn't seen it. Someone who doesn't have it is sent nothing about it.
- **A parent is still sent every conversation,** as today, because of "Show conversations I'm not in". For a parent, being left out or not yet filled in is a matter of what the screen shows with that switch off.
- **Private history entries,** with their files, are sent to parents, to whoever made them and to whoever they affected.
- **The shared session's token** gains two claims from the setting, `reads_hand_ins` and `uses_messages`. With the first, it is sent every child's hand-ins and the messages with a `said_with`. With the second, it is sent every conversation a child is in.

On December 28, 2026, 33 queries for all of this were put to the parser of the PowerSync service this app runs, 1.26.1. It took them all, and refused a deliberately broken one. **No device has synced through any of them yet.** That is the first job of phase 3, and of phase 4 for the two kinds of shares.

### What may be written

Task steps are written on the device and uploaded, as now, so they work offline. [The rules](../packages/data/src/policy/tables.ts) change:

- A row in `task_grades` or a request for changes is a parent's. So is Done, for a task that has ever been handed in for review. The upload route looks that up and gives it to the rules, as it does `notDoneByParent` for a chore.
- A hand-in names the series' own person as whose work it is, or whoever is doing it when the series has nobody.
- What the shared session may do comes from the setting as the server holds it. The rules are given it along with the principal.

Messages still go through the server:

| Route | What |
| --- | --- |
| `POST /api/messages/messages` | also takes `about`, its name and what it is in, `saidWith`, `waitsForAnswer`, and `asMemberId` from a shared session that is allowed it |
| `POST /api/messages/messages/[messageId]/about` | changes what a message is about |
| `POST /api/messages/threads/[threadId]/people` | goes on about a thing with other people. `about`, `participantIds` (who is in it from now on), `see` (`everything` or `from_now`), `include` (any of `messages`, `hand_ins`, `grades`, `feedback`, and all four if it is left out), `fillIn` (who gets what they missed) and a message, which may be empty when someone is new or is being filled in, or when the sender is leaving. It writes the conversation, both kinds of shares, the line and the message in one transaction |

- **The server shares only what the sender can see,** and answers with an error if asked for more. Only the server writes `message_shares` and `hand_in_shares`.
- Replying to a message, reacting to it and acknowledging it are open to whoever it was shared with. Editing and taking down stay as they are.
- `openThread` no longer makes a `linked` thread.
- None of these routes is served while changes are paused.

**Offline.** A pointer goes with its message in [the outbox](../packages/data/src/messages/outbox.ts). Words that came with a hand-in wait there until the hand-in itself has been uploaded. If they still arrive first, the server answers 425, which the outbox already tries again. Changing who is in a discussion needs a connection.

## Moving what is there

The migrations do this as the server starts, once. Each part is safe to run again.

1. **Old discussions.** Each message in a `linked` thread points at what its thread was about: `all:tasks`, `all:chores`, `all:calendar`, `all:money` or `series:<id>`. An id that isn't one of these leaves its messages without a pointer. The threads become groups, with their titles.
2. **Notes and feedback.** Each note becomes a message with its own author and date. It is about its hand-in, or else its task, and is in the child's conversation with all the parents. For work that was nobody's, the child who wrote it counts. Where no child was involved, it goes to the Parents conversation. None is unread, and no conversation moves up for it.
3. **Files** on an update that handed nothing in move to that message.
4. **Grades** move to `task_grades`. One that doesn't name its hand-in gets the last one before it, and so does an outcome.
5. **Updates that only said something** are deleted once their words have moved. The rest keep everything but the note and the grade.
6. **`answered_field_ids`** is filled from the answers there are.
7. **History entries** of tasks that hold a note, a grade or a file become private. Nothing is taken out of them.

**It has to be done with changes paused,** under [the cutover protocol](powersync-migration.md#the-cutover-protocol): pause, wait until no device on the list has anything unsent, deploy with a higher `CLIENT_BUILD`, and require that build. A device that comes back later with an old note still waiting would have it refused, so the list has to be clear first. Rehearse it on a copy of the family's database. Compare counts before and after: notes with messages, files with files, grades with grades.

If the import from InstantDB is still there, [its mapping](../scripts/migrate/mapping.mjs) writes the new shape.

---

## Phases

Each is on the web and the phone, and each can go live alone. "Pass when" lists what has to be shown by tests, in three browsers where it says so.

### 1. Pointers, for tasks and today's buttons

Addresses and ways up; the new columns on `messages`; the label in the chat; the thing beside the chat; going to it and back; the message box's rules; "This is about…"; a thing's own messages, and the row of faces for choosing who gets the next one. For tasks, task files, series, and the pages that have a button today: Chores, Tasks, Calendar and Finance on the web, and a series or a task on the phone. Old discussions move (part 1).

**Pass when:**

- Eli asks about a task in the ongoing conversation with Dana. Dana answers without choosing anything, and both messages show on the task for both of them, and for nobody else.
- A message sent two days ago and first opened now is answered with its pointer. One seen yesterday is not, and one tap points at it again.
- With the pointer taken off, nothing in the chat says so.
- With one face changed, the next message goes to exactly the people whose faces are on.
- Going to the task from the chat scrolls to it and flashes it, and the way back returns to the same message with the half-written answer. In three browsers.
- A task that is deleted keeps its name in the chat and still shows under its series in the filter's reading.
- A message with a pointer, written offline, arrives once with its pointer.
- Every old discussion has the same people and the same number of messages as before.

### 2. The filter

**Pass when:**

- Each step's count is the number of messages it then shows, with the switch on and off.
- A conversation of 5,000 messages filters without a visible wait on the family's oldest iPad. Measure it.
- Stepping through in the conversation reaches each match, including those not loaded yet.

### 3. A task as one stream

The new sync rules first, tried on real devices. Then the stream, handing in, approving, feedback as messages, the small lines, "Without logging in", and the rest of the move (parts 2 to 7).

**Pass when:**

- **Fay's own local database holds no hand-in, answer, file name, note, grade or private history entry of Eli's.** The test reads the database, not the screen. So does one for the shared session, with each switch on and off.
- Fay can still check off Eli's chore when its required answers are in, and not when they aren't.
- The write rules' matrix shows a grade, an approval and a request for changes refused from a child, a sibling and the shared session. So is Done after a child has taken work back.
- Every line of [the table of what tasks do now](#everything-tasks-do-now-and-where-it-goes) has a test.
- On a copy of the family's database, the counts before and after agree.
- A hand-in with words, made offline, arrives as both, in order. One without words, its approval and its grade leave no message and no new conversation.
- Turning a switch off takes effect on a connected device within ten minutes.

### 4. People come and go

**Pass when:**

- **The kitchen table, played through on real devices, in three browsers.** Sam and Eli talk. Sam brings Dana in, and Dana has everything they said. Sam leaves, and Dana and Eli go on. Eli goes on with Fay, without Dana. Sam writes again. At each step, each person's screen shows what they should see and nothing more, and so does a child's own database.
- Someone who is left out gets no message, notice, count or line. A child's database says nothing of it either.
- Going back to just Eli goes on in the direct chat with him, with the earlier messages folded for both.
- Eli brings Fay in with everything, and Fay can open his hand-in, see its grade and read the feedback.
- The server refuses to share a message or a hand-in that the sender can't see.
- With each switch off in turn, Fay's own database holds what the sheet listed, and nothing of the kind that was off. With Grades off, that means no grade anywhere, in the history too.
- Eli's next hand-in is not in Fay's database.
- Sam and Eli go on without Dana, and Dana writes. Sam and Eli are both offered to fill Dana in, and Dana sees nothing of it. Eli does it. Dana has the messages, in their places, and Sam is no longer offered.
- The same with Fay in place of Dana: the messages are not in Fay's database until someone fills Fay in.
- What Dana and Sam said to each other in their own chat is not in Eli's database, and Eli's next message doesn't offer it. The rest of Dana and Eli's chat is not in Fay's.
- A message taken down is gone for everyone it was shared with.
- The same people always end up in the same conversation.

### 5. Stuck, waiting, notices, and keeping an answer

**Pass when:**

- A question with the switch on blocks the task, is on Dana's list, and leaves it when Dana answers. Eli puts the task back with one tap.
- A hand-in gives each parent one notice, held by quiet hours like a message.
- The count agrees with what To Review shows.

### 6. Everything else

Chores, routines, countdown runs, time off, the calendar, money, posts, history, files, days, weeks, months, years and the Nepali line. "Discuss this" on the pages that have none.

David asked for a chore and a calendar event first, ahead of phase 3, since starting from the thing itself is what he expects to use most. [Those two are built](#december-28-2026--chores-and-calendar-events-ahead-of-the-rest-of-phase-6). The rest waits for its turn.

**Pass when:**

- Every kind in [the table](#what-can-be-pointed-at) can be pointed at, opened beside the chat, gone to and come back from. In three browsers.
- A chore in two routines shows a line for each.
- A message about this week, which is in two years, is found under both.
- After a published calendar corrects the length of a Nepali month, a message about that month is still about it, and one about a day on its edge is under the right month.

### 7. Later: part of a thing

David wants this, later, and asked that it be remembered. A page of a PDF, a place in a picture, a point in a recording. The pointer gains where in the thing it points. Tapping it opens the file there. Not designed yet.

### 8. Later: a message into a task or an event

David likes this one too. "Make this a task" or "Add to the calendar" on a message starts one from its words, and [the reader of plain words](../packages/data/src/calendar/typed.ts) already understands events. The new thing links back to the message. Not designed yet.

---

## Left out

- **Suggesting a change** that waits for a parent to accept. It is separate from messages, and in [the idea backlog](organized-aspirational-features.md).
- **Pointing at two things in one message.**
- **Pointing at a person, a setting or another conversation.**
- **Filing a series under its chore.** Messages about Biology don't show under the chore whose turn brings it up.
- **Anything in the InstantDB version.**

## What was checked for this document

- **By running it:** the shapes of the sync rules, with the service's own parser. The write rules as they are, which accept a grade and an approval from a child, a sibling and the shared session. The Nepali dates in the examples. The four drawings, which open and work. In the one of people coming and going, the kitchen table was played through, looking at each person's screen.
- **By reading the code,** on December 28, 2026: what a device is sent, the write rules, the message routes, how a picked name works, and what tasks do now.
- **Not checked:** how fast the filter is, syncing through any of the new rules, and how many old notes the family has to move.

## Implementation log

### December 28, 2026 — phase 1, pointers

Built on the web and the phone, for tasks, their files, series, and the four pages. On st.dat.im since December 28, 2026, and not on fam.dat.im.

**Where it is.** `packages/data/src/things/` is the only place that knows what an address is, what a thing is in, and how it stands. The web, the phone and the server all use it. `components/sync/things/` and `mobile/src/powersync/things/` draw it. `about`, `about_name` and `about_within` came with migration `0037`, which also moved the old discussions.

**The old discussions.** They were about a page or a series, never one task. Each is now an ordinary group, with the same people and the same messages, and every message in it points at the page or series it was about. An import of the family's own export was rehearsed, and every check passed.

**Filled in while building:**

- The faces on a thing lead to the conversation those people already have. If there are several, it is the one this thing was last discussed in, then the latest. If there is none, a new one starts.
- A child had no page for a whole series on the web. `/task-series/<id>` now shows one, with every task, to whoever isn't a parent. That is where "Open in Reading" leads. A parent gets the editor, as before.
- On the phone, a thing opens as a page that slides up over the conversation, and "Open in Reading" goes to the series page. That page has a new last card, "Every task", so that a task that isn't due today can be scrolled to as well.
- On the phone, the way back is the page's own Back button, which names the tab they came from. The conversation stays open underneath, so the place in it and the half-written answer are as they were.
- Whoever opens a thing with "Discuss this" starts at its newest messages. Whoever taps a label starts at the top of the thing.
- `CLIENT_BUILD` is 2. A phone with the older app can do everything but its old "Discussion" button, which the server no longer answers.

**Tested:** each "Pass when" line of this phase. In Chromium, Firefox and WebKit against the real sync service: a question and its answer with nothing chosen, seen by those two and nobody else; the faces; there and back, for a parent on a computer and a child at a phone's width; and taking the pointer off, offering it and changing it. The rest are tests of the data layer, the server and the migration. The phone's screens are tested over a real local database with React Native stood in for, so how they look, the slide and the scrolling have not been seen on a phone.

### December 28, 2026 — phase 2, the filter

Built on the web and the phone. On st.dat.im since December 28, 2026, and not on fam.dat.im.

**Where it is.** `packages/data/src/things/filter.ts` decides what each step is called, what it holds and how many messages that is. The web (`components/sync/messages/Filter.tsx`) and the phone (`mobile/src/powersync/messages/Filter.js`) draw the same lines from it. What each message in a conversation is about is read once, so choosing a step reads nothing but the messages it shows.

**A limit in the sync service, found with 5,000 messages.** The service looks up at most 1,000 things to decide what one person is sent, and past that it sends them nothing at all, of anything. A message's files, reactions and "seen" marks were found by their message, so anyone whose conversations came to about 1,000 messages would have stopped getting any changes. It was there before this phase. The family had 42 messages in the October export. Migration `0038` gives those three tables the conversation their message is in, which the database fills in, and the service goes by that. A contract test refuses a lookup by anything but the conversation.

**Filled in while building:**

- It opens from a button at the top of a conversation, from "Messages about the same" in a message's menu, and by holding a label or clicking it with the right button.
- Opened from the button, it starts with what was talked about lately, and with task series, chores, the calendar and money.
- "From" narrows it to one person's messages, with or without a thing chosen.
- "Only these" shows the matches alone. "In the conversation" shows everything, starts at the latest match, and has arrows with "2 of 5".
- Sending something the filter would hide turns the filter off, so whoever sends a message always sees it.
- What the filter hides is not counted as read.
- On the web the filter is in the page's address, so it is the same after going to a task and coming back. On the phone the conversation stays open underneath.

**A reply that lost what it answered.** Someone who pressed Reply and then Enter at once could send an ordinary message, as the box took note of the reply a moment after the press. The browser tests caught it, 3 times of 4 in Chromium. It now does so within the press, on the web and the phone.

**Measured,** in a conversation of 5,000 messages, on David's Mac:

| | Chromium | Firefox | WebKit | Chromium, its processor slowed six times |
|---|---|---|---|---|
| Opening the filter, with its counts | 0.2 s | 0.5 s | 0.2 s | 0.5 s |
| Showing only the matches | 0.2 s | 0.5 s | 0.2 s | 0.3 s |
| Going to a match 900 messages back | 1.2 s | 1.5 s | 1.0 s | 4.0 s |
| Going to a match 4,960 messages back | 3.6 s | 4.6 s | 4.5 s | 10.9 s |

Slowing Chromium is only a stand-in for an old iPad. It slows the page and not the database beside it, and no real iPad has been measured. Going far back takes as long as it does because everything in between is loaded and drawn. If that ever matters, the conversation needs to load only what is around the match.

**Tested:** each "Pass when" line but the one that needs the iPad. Counts against what is shown, for every step, with the switch on and off, in the data layer and in all three browsers; matches 10, 900, 2,500 and 4,960 messages back; and there and back with the filter kept. 5,000 messages with a reaction on each, among 101 conversations, reach a device through the real sync service. Migration `0038` was rehearsed there with messages already in the database: a device that was connected and a new one both had everything. The phone's screens are tested over a real local database with React Native stood in for, and have not been seen on a phone.

### December 28, 2026 — chores and calendar events, ahead of the rest of phase 6

Built on the web and the phone, and on neither site yet. It needs no migration and no change to the sync service.

**From a chore.** On the web its details have "Discuss this". On the phone a chore had no details, so its name on the card now opens some: when it is, how often, what it is worth, a button to check it off for each person who has it, and its tasks. A step of a routine opens the same way on the web. On the phone, a routine's steps are not listed, so one opens only from a message or a search.

**From an event.** Its details have "Discuss this", on the web's calendar and dashboard cards and on the phone's calendar.

**From a message.** "Something in the app" offers today's events and chores after today's tasks, and its search finds any chore or event by name. Opened from a message, a parent can edit the event there, and on the web the chore too.

**Filled in while building.** David has not confirmed these:

- One day's turn at a chore is what a message from that day is about: `chore_on:<chore>.<day>`. A chore or an event that happens once is simply itself, and so is a chore opened from the list of all chores.
- Beside the messages of one time is a choice of "This time" or "Every time". It changes which messages are shown and what the next one is about. The details over them stay on the day.
- A label says how the thing stands now: "Mon, Mar 1 · Eli and Fay · Done", or "Every week on Saturday".
- A date that was taken off the calendar, or an event moved to other days, says "Not on the calendar now". Its messages stay under every time.
- "Open in Chores" goes to the day, shows someone who has the chore, and opens the routine or the "Done" list it is put away in. "Show on the calendar" goes to the date in whichever view was last used.
- On the phone these lead to another tab, so the way back there is a small button at the foot of the page: "Back to Messages". The conversation is as it was left.

**Known limits.**

- An event that the calendar's own filters leave out is not flashed. The calendar only goes to its date.
- Events on the calendar have no bubble with a count. They are too small for one. Chores have it.
- "The day" and routines are not ways up yet. They come with the rest of phase 6.

**Tested:** in Chromium, Firefox and WebKit against the real sync service: from a chore and from an event to a message, its answer, and there and back; "This time" and "Every time"; one date of a repeating event that was changed alone; and a routine's step. Addresses, labels, ways up, counts and search are tested in the data layer. The phone's screens are tested over a real local database with React Native stood in for, and have not been seen on a phone.
