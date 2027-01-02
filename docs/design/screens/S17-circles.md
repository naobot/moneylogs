# S17 goal circles: the circle page, its sheets, the circle wizard, and circles on /goals and Home

Source: the circles boards on the "goals" mockups canvas (https://claude.ai/artifact/QafK7quQSaduPYjQq59urV):
CirclePage, CircleMenus, CircleJoin, CircleWizard (and its step boards), GoalsCircles and HomeCircles. Made after the
audit (2026-12). Built in PRs #465 (model, rules, callables), #466 (the % mirror) and the circle page PR.
Notifications, reminders, report / block and the clean-up come after them. The copy below is what shipped. Where the
canvas wording differs, the code wins.

## Decisions made in review (these win over the notes below)

- **A circle is a few friends (at most 8), each with a goal of their own, for the same days.** Each brings a goal on
  their own log, with their own amounts. The goal stays private (`users/{id}/goals`). Each person is in at most 10
  open circles.
- **Members see each other's % and state only.** The % is spent ÷ limit, the state on track / ahead of pace / over,
  plus a label each member writes for themselves ("less eating out"). Never amounts, currencies, the log, categories
  or keywords. The wizard's "shown" step says what's shown and what never is.
- **The creator picks the rhythm:** every day, or one day of the week. On those days "how's it going?" asks for a
  mood (five fixed moods) and an optional line.
- **Moods are plain horizontal kaomoji:** great (≧▽≦), good (•‿•), so-so (•\_•), wobbly (•~•), rough (T_T). They're
  kept simple and well apart from the budget buddy's cat faces. A member's latest mood sits in a small speech bubble
  directly above their avatar in the member list.
- **Talk is free text** (up to 280 characters) with reactions, and cheers from the friend-poke list. Report and block
  for messages come with the notifications PR.
- **"Circle" is the name.**
- **(2026-12-29) A circle doesn't make goals; you bring one.** Goals and circles are separate: one goal can be in
  several circles with exactly its days, and stays when you leave. The wizard's goal step asks "Which goal?" with
  your open goals for those days ("also in flatmates" beside one in other circles) and "a new goal…". With none it's
  the goal wizard straight away. At 20 open goals only the existing ones can come in. A goal in any circle keeps its
  days and can't be deleted until it's out of them all.
- **(2026-12-29) Cheering is on the people, not the composer.** While a circle runs, tapping someone else's row
  opens "cheer someone on" with them picked; ⋯ has "cheer everyone on…". The composer's ♡ is gone (it read as an
  unexplained, off-centre glyph).
- **(2026-12-29) Before its first day a circle looks like it hasn't started.** A dashed card where "how's it going?"
  would be says "starts in 4 days · fri 1 jan" and "Talk's open now. Check-ins and cheers start on day one." Rows
  have no meter or %, only "ready"; there's no pace, no check-in and no way to cheer. The talk stays open for hellos.

## Notes

1. **`/c/:circleId`** (signed in; members only; `src/features/circles/CircleRoute.tsx`).
   - Striped title bar with the circle's name and ⋯. On phones the meta line sits under it ("january · sundays · day
     10 of 31"); on wide screens it's in the bar.
   - **how's it going?** A sheet card (2px frame), shown on a check-in day until you've posted that day. It has five
     mood squares (inverted when picked), "a line, if you like", and POST.
   - **starts in N days · fri 1 jan** (before the first day only): a dashed sheet card in the check-in card's place.
   - Under your own row, "your goal" and its sentence (only you see it), opening it on `/goals?goal={id}`.
   - **in it · N**, with "pace today N%" at the right while it runs. You come first, then the others in the order
     they joined. While it runs, the others' rows are buttons that cheer them on, with "Tap someone to cheer them
     on." under the list. Each row has:
     - a 48px column with the mood bubble (hidden with no mood yet) over the avatar;
     - the name · label, cut off rather than wrapped, and the % at the right (inverted when over);
     - the goal meter (dashed frame, heavy when over, dotted before it starts, with the pace tick);
     - one line: state · mood ("ahead of pace · good, today", "no word yet").

     Before the start there's no meter and the line reads "ready" (list rows elsewhere say "starts in N days"); with
     no limit yet (a percentage with nothing to compare with),
     "no limit yet". Once a goal has closed it shows its outcome ("✓ met" / "missed").

   - **talk**: oldest first, with a dotted divider per day ("today", "yesterday", "3 jan"). The latest 200 are
     loaded.
     - Text: "who · time" over a framed box, at the left; yours are at the right, inverted.
     - Check-ins: a dashed row with the face, "Mika is feeling good" and the line.
     - Cheers: one centred line, "Kai cheered Sam: _one day at a time_".
     - The talk sits in a fixed-height box (`clamp(16rem, 55vh, 30rem)`) that scrolls on its own, so it never
       lengthens the page. It opens at the newest message and follows new ones while you're at the bottom (your own
       always); scrolled up to read, you stay put.
       - One person's text messages within 5 minutes of each other run under a single "who · time".
     - Photos: a photo, with or without words, sits under its caption in a frame fitted to a 200px square at its
       own shape (held while it loads). It always shows "who · time", the place to tap to react to it. Tapping the
       photo opens it full size, with "react or more…" (yours: "react or delete…"). The composer's photo button
       picks one; a thumbnail with × sits above the line until it's sent, and send shows dots while it uploads.
       Every photo is re-encoded to a JPEG of at most 1600px in the browser, which drops its location and other
       metadata; a photo too big after that (2 MB) or that can't be read says so in a toast. Each person may send
       20 photos a day in a circle, and a circle 250 MB over its life (`circlePhotoLanded` deletes any past that,
       or any it can't count, and the message shows "photo unavailable"); a message that fails to send takes its
       photo back out of Storage.
       - Photos live at `circles/{circleId}/{uid}/` in Storage, seen by members only: the app loads them through the
         rules (getBlob), never as download links, and anyone leaving the circle revokes any link minted earlier, so
         former members can't keep opening them. Deleting a message deletes its photo; a moderator's removal revokes its link (kept for a restore); clearing the talk, or the last
         member leaving, deletes them all. Notifications say "sent a photo" or "photo: {caption}".
     - Reactions sit under a message as the bare pixel icons (heart, star, high five, check), one per person, with
       no frames and no counts: two hearts are two hearts (circles are small). Alike ones sit together, yours first,
       in full ink; others' muted. Tapping yours takes it back; tapping someone else's gives yours the same. Stored
       as the glyphs ♡ ☆ (っ) ✓, as before.

     With no messages: "Nothing said yet. Say hello, or tap someone above to cheer them on." ("Say hello while you
     wait." before the start.)

     - **Composer**, straight under the talk's box: the photo button, "say something…" and send.

   - **Not a member** (left, removed, or a wrong link): "This circle isn't open to you…" with "to my goals".
   - **Invited**: who asked, when, the check-in rhythm, who's in it (names and labels, no %), what joining means, and
     "not now" / "join with a goal". If it can no longer be joined, a `!` line says why and join is off.
2. **Sheets** (black header, ×).
   - **A message**: react (heart, star, high five (a raised hand), check as pixel icons, the picked one inverted). Someone else's message adds "cheer X on…" (while it runs); your own
     adds "delete this message".
   - **⋯**:
     - "invite friends" with "N of 8" (off when full);
     - "cheer everyone on…" (or "cheer X on…" with one other), while it runs;
     - "change what others see";
     - "see my goal" (to `/goals?goal={id}`, its sheet);
     - "rename circle" (the creator only);
     - "leave circle", in bold.

     A note under the rows says what leaving does. Invite, label and rename have ‹ back to the menu.

   - **Cheer someone on**: who (the others, then "everyone"), then the cheers as stacked rows. Tapping one sends it.
   - **Leave**: "leave this circle?" with "stay" / "leave". Your goal carries on as a private one.
3. **Circle wizard** (sheet "new circle · step N of 6" / "join circle · step N of 3").
   - **circle**: the name ("january, gently"), then the period radio rows as in the goal wizard (presets from this
     month on, or "my own dates…").
   - **rhythm**: ChoiceCards for every day / once a week, then seven day squares (Sunday by default).
   - **friends**: the FriendPicker, with "N of 8 with you". Starting alone is fine.
   - **goal**: "Which goal?": your open goals with exactly the circle's days (the sentence, and "also in …" when
     it's in other circles), then "a new goal…". Picking "a new goal…" (or having none to pick) runs the goal wizard's
     own steps (log · count · limit · compared with), shown as one "goal" square; back from its first step returns
     to the choice. "when" is left out: a line at the top gives the circle's days. Coming back to it from a later
     step opens it on its last step, still filled in.
   - **shown**: "a label for your goal", a preview row of what the others see (your avatar, name · label, 0%), and
     "shown" / "never" lists.
   - **check**: every choice, each with "change". The main button reads "start · invite N", "start circle" or "join".
     A refusal from the server shows as a `!` line (full, too many circles, too many goals, the invite has gone).
4. **/goals** gets a **circles** section between open and past goals, with "+ new circle" (hidden at 10 open, and
   when there's no log to set a goal on; at 20 open goals it shows while you have an open goal to bring). It lists:
   - invites first ("Mika asked you into **no-spend february**", with an inverted "invite" tag);
   - then your circles, ending soonest, each with its name, your %, and "january · 4 in it · on track";
   - ended circles last, on dotted rules.

   With none: "A circle is a few friends, each with a goal of their own for the same days. You see each other's %
   and how it's going, never amounts." `/goals?circle=new` opens the wizard.

5. **Home's goals section** lists invites and up to two open circles under the goals, as compact rows linking to
   `/c/:id`.

## Notifications, moderation and clean-up (circles-4)

- `circle_invite`: one per circle (`circle_invite_{id}`), push + email; deleted when you join or decline.
- `circle_message`: one unread note per circle, kept in step through a server-only
  `circles/{id}/notices/{userDocId}` doc in a transaction (messages at once can't both push; a redelivered
  event isn't counted twice; a late one only adds to the count). Deleting the quoted message (its author or a
  moderator) empties the excerpt. A moderator's restore notifies no one and can't go into cleared talk. The first message pushes; later ones update it (count, latest speaker,
  excerpt) without pushing; once it's read, the next message starts a fresh note. Cheers don't notify. Opening the
  circle marks its talk and reminder notes read. Push only by default.
- `circle_checkin_due`: hourly; 19:00–21:59 in your zone on a check-in day you haven't answered
  (`members.lastCheckIn`, set by the server from your check-in message). Once per circle and day.
- `circle_ended`: once every member's goal has closed: "2 of 3 met their goals" (goals that ended with their log don't
  count).
- Muting (⋯ → "mute notifications", `members.muted`) stops talk notes and reminders, not invites or the ending.
- Blocks: no talk notes either way between a blocked pair; a blocked member's messages fold behind "show" (HiddenByBlock).
  The message sheet adds "report this message" and "block {name}"; reports go to the existing admin queue as a
  "circleMessage".
- Daily at 04:00 UTC, circles that ended over 30 days ago lose their talk and open invites (`talkClearedAt`); the
  page then says "The talk was cleared a month after the circle ended" and has no composer.
- Once a circle has ended, a member with no mood shows no "no word yet".
