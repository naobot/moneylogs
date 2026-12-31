# User states and flows

The seeded accounts are long-time users: Alice has "something in every state", which is
exactly why first-run problems slip past. This page lists the states a person can be in,
the accounts that put you in each one, and the flows to walk before a feature ships.
Each flow has an id (F1, F2…). Playwright walkthroughs will follow the same ids, so this
page is also their spec.

## Test accounts

Run `firebase emulators:start` (with the functions built), then `npm run seed-emulator`.
In a session that already has data, `npm run reseed` clears Firestore and Auth and seeds
again. Both stop before writing anything if the Functions emulator isn't running its
Firestore triggers, which build the profiles, month totals and notifications. Every
account's password is `test123`.

| Account                    | Stage                                                                                                       | Reset                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `fresh@test.com`           | Just signed up; `onboardingPending`, so every page sends them to `/welcome`; email unconfirmed              | `npm run reset-persona -- fresh`                       |
| `empty@test.com`           | Finished the wizard (Toronto, CAD); empty personal log; tour and Home nudge not seen yet; email unconfirmed | `npm run reset-persona -- empty`                       |
| `lapsed@test.com`          | Joined ~6 months ago (Sydney, AUD), logged three months, quiet since; this month is empty                   | `npm run reset-persona -- lapsed`                      |
| `alice.vancouver@test.com` | Long-time user with something in every state                                                                | `npm run reseed`                                       |
| any new email              | Not an account yet: sign up through one of the invite links below                                           | (restart the emulators)                                |
| signed out                 | Spectator on a public log, landing pages                                                                    | sign out, or use a private window                      |
| guest                      | "Try without an account" on the landing page or `/login`, in a private window                               | sign out (confirms first), or close the private window |

`npm run reset-persona -- all` resets all three. Resetting deletes the account through the
real `deleteAccount` function, so whatever a persona did in someone else's log stays
behind as "deleted user", just as it would in production.

**Alice's friends and knick-knacks.**

- Friends with Bob and Charlie. Diana's friend request is waiting.
- Six knick-knacks kept: two acorns to give away, plus a super common, a rare and a special from the forest spirit.
- Waiting for her buddy to reveal: a chestnut from her personal log, and the milestone knick-knacks the server awarded for her activity. Once kept, milestones can't be given away.
- Waiting to be unwrapped: a gift from Bob. Home opens "a gift is waiting" (who from, not what) on every visit until it's unwrapped; × closes it for that visit only. It holds back for a `?unwrap=` link or another window already open (the currency prompt, the sublog slides).
- Bob has a shelf on his profile.
- Her drawer header's "N/32 see all" opens the whole collection, which shows what she keeps, plus a ? for everything still out there. Give away both acorns and the acorn stays in the collection, dotted and faded ("had once", from `users.knickKnacksKept`). A new user (`fresh@`) sees "0/N see all" and a sheet of only ?s. Friends' profiles never show the collection, only the shelf.

**Alice's split costs.** `bali 2026` splits with Bob from the 1st of this month, and Bob owes her USD 80. Her
personal log splits with "Mum", a person without an account, who owes her CAD 77. `Alice + Bob home` splits nothing
(the "off" case). See F6i.

**Invite links** (the seed prints them; the codes are fixed):

- friend: `http://localhost:5173/invite/alice-0001`
- friend codes (typed into "add by friend code"; a request, never friends straight away): Alice `A11C-E000`, Erik `ER1K-0000` (not Alice's friend yet)
- social log: `/g/<roommates id>/join/roommates1` (Alice's ongoing log; its invite link, from Manage → invite link). The bare `/g/<id>/invite` only works for someone with an in-app invite to it.
- financial log: `/l/<home id>/invite` (Alice + Bob's shared log)

**Device state.** Tips, theme and drafts live in the browser (`ML__*` keys), so a
browser you've used before hides first-visit behaviour. Open any page with
`?fresh-device` (dev only) to forget them while staying signed in, or use a private
window for a completely clean first visit.

## State dimensions

A screen can look different along each of these. When a feature touches one, check the
values in bold. Those are the ones that get missed.

| Dimension     | Values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Where it lives                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account stage | signed out · **guest** (anonymous sign-in, no email yet) · **onboarding pending** · **just onboarded** · established · **lapsed**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `isAnonymous` (Firebase Auth), `onboardingPending`, `tutorials.*`, `createdAt`, `logLastViewedAt`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Email         | confirmed (all seeded users, `lapsed@`) · **unconfirmed** (`fresh@`, `empty@`): no friend requests, friend code, invite link, gifts or log invites · grandfathered (made before 23 Nov 2026)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Firebase Auth `emailVerified` + `metadata.creationTime` (`src/utils/confirmedEmail.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| How they came | **direct sign-up** · **friend invite** · **log invite** · **ledger invite** · spectator link                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `/invite/:code`, `/g/:id/join/:code` (log invite link), `/g/:id/invite` (in-app invite), `/l/:id/invite`, `?next=` through the wizard                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Content       | **nothing at all** · **personal log only** · one group log · many logs · archived logs · a group log open to anyone with the link (default) / **signed in** / **members only**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `groups`, `personalLedgerId`, ledgers `memberUids`, log_groups `memberUids` (server-kept) and `visibility`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Social        | **no friends** · friends · pending requests · **no knick-knacks** · finds · **friends list hidden** (default) / shown · **left off others' lists**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `friendships`, `users/{id}/knickknacks`, `users.knickKnacksKept`, `users.showFriends`, `users.hideFromFriendLists`, `friendLists/{id}`, `nudges`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Blocks        | **blocked no one** (no "blocked" list on /me, no hidden rows) · blocked someone (their posts and comments fold to "hidden: you blocked them", their notifications are left out, their profile shows only unblock) · **blocked by someone** (requests, invite links, log invites and joining their logs fail vaguely; gifts and pokes are gone with the friendship) · reported something                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `users/{id}/blocks/{blockedUserDocId}` (owner-read, server-written), `reports/` and `report_counts/{uid}` (server-only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| This month    | **no entries yet** · under budget · near / over budget · **no budgets set**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | ledger `months/{YYYY-MM}`, category budgets                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Past budgets  | **never edited** (past months use today's budgets) · edited (months up to the edit keep their own)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | ledger `budgetSnapshots/{YYYY-MM}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Scheduled     | **none** (a fixed category shows only `[+ scheduled payment]` and its help) · own · someone else's (shared log, read-only) · paused                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | ledger `schedules/{id}` (`nextDue`/`nextDueAt` server-only), entries `scheduleId` (set by the scheduler, or on the entry an add-form repeat started from), `scheduled_logged` notifications                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Split costs   | **off** (every log until turned on; no balances view, nothing changes) · on, **just turned on** (balances: all square) · owed / owing · **intro not seen** (Home opens the slides once) · **solo log, no people yet** · paid by a person · payments hidden on this device · **a member left owing** ("someone who left" with no entry of theirs to name them)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | ledger `split` (`on`, `since`, `weights`, `byCategory`), `people` / `peopleIds`, entries `split`, `paidBy`, `kind: "payment"` with `from` / `to`, server-only `balances/current`, `split_changed` / `payment_recorded` notifications, `tutorials.splitIntro`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Sublogs       | **none** · parent · sublog · **shared sublog with members outside the parent** · unlinked (past months frozen) · **intro not seen**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `sublogLinks/{linkId}` (server-only), ledger `parentLink` and category `sublog` (link id only), parent `hasRollups` and `rollups/{YYYY-MM}__{linkId}`, `tutorials.sublogIntro`, `sublog_counted` notifications                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Goals         | **none** (Home has one line and "+ new goal"; /goals shows what a goal is and "set a goal") · open: on track / ahead of pace / **over** / **upcoming** (dotted, no figures) · **log no longer readable** (row says so, doesn't open) · 20 open (no "+ new goal") · past: met / missed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `users/{id}/goals` (`ledgerId`, `scope`, `currency`, `period`, `target`; server-only `closesAt`, `result`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Goal circles  | **none** (/goals' "circles" section says what a circle is; Home shows nothing extra) · **invited** (an "invite" row on /goals and Home; `/c/:id` shows who asked, the days and who's in it, with "join with a goal" / "not now") · in one: **just started** (only you, no talk yet) · check-in **due** ("how's it going?" card) / done today · members on track / ahead of pace / **over** / **no limit yet** / **starts soon** · **ended** (outcomes; dotted row under the open ones) · **muted** (⋯ says "unmute notifications") · someone **blocked** (their messages folded behind "show") · **talk cleared** (30 days after the end: the talk says so, no composer) · **not a member** (`/c/:id` says it isn't open to you) · 10 open (no "+ new circle")                                                                                                                         | `circles/{id}` (`title`, `period`, `rhythm`, `weekday`, `memberUids`, `members`, `createdBy`), `members/{userDocId}` (`label`, `share` %, `outcome`, `muted`, `lastCheckIn`), `talkClearedAt` on the circle, `messages/`, `circleInvites/{userDocId}`; a member's goal carries `circleId`, `circleLedgerId`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Place         | **no city** (timezone only, or a bare zone: no local lines, no lookups) · city picked · buddy weather/holiday/season lines on (default with a city) / **off** · **city picked before Dec 2026 without coordinates** (until backfill-place-coords)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `users.timezone`, `users.timezonePlace`, `users.placeCoords` (rounded 0.1°) + `users.placeCountry`, all private (not in `profiles/`); `users.buddyLocal`; last answer kept per device in `ML__buddy_local_{userDocId}` (3 h, same day + city; cleared on sign-out)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Currencies    | **never set** (accounts from before Dec 2026: pickers offer the 11 common ones, and /me lists them as "other currencies" until changed; Home asks once to confirm, `users.tutorials.currenciesIntro`) · **new account, none added** (pickers offer only the default, plus search) · own list (pickers offer it, the default first, plus the log's currency and the current one) · **one added from a picker's search** (kept from then on)                                                                                                                                                                                                                                                                                                                                                                                                                                             | `users.defaultCurrency`, `users.currencies` (every currency they use, default included; set by the welcome wizard, the /me profile and search picks), `ML__lastCurrency` (a new post's first row)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Month review  | outside the 1st–3rd · **due** (a card in the buddy banner on home and the log) · snoozed · reviewing (card on last month's stats) · done / dismissed · **last month empty** (never asked)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `users/{id}/monthReviews/{ledgerId}_{YYYY-MM}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Year review   | **before 24 Dec** (local; no stats card, no pop-up, `?review=` dropped) · open, **not opened yet** (fresh row under the summary of every stats view (week, month, quarter, year) of the year in every financial log, and of the next year's until 31 Jan; fresh row under the buddy banner on the dashboard 24 Dec – 31 Jan, same 7-entry rule as the pop-up; dashboard pop-up 24 Dec – 31 Jan with 7+ own entries in the year in tracked logs (archived logs count only if turned back on), shown even when every log is archived, once) · pop-up answered (the dashboard row stays) · opened (quiet "2026 IN REVIEW" button under "share today" / "share december" by the total — in the aside on wide screens; quiet link on the dashboard until 31 Jan) · **fewer than 7 entries** (no pop-up, no push, no dashboard row; the stats row still shows) · a quiet year (fewer slides) | `users/{id}/yearReviews/{year}` (server-built, owner-read, cached 6 h until 2 Jan, then a day at a time; years before 2024 are never offered), `users.yearReview.{year}.openedAt` / `.promptedAt` / `.eligibleAt` (first count that found 7+ entries; no device counts again), `ML__year_review_short_{userDocId}_{year}` (the local day a count came out short: not counted again that day unless an entry for that year is logged on this device; **none**: counted on the next dashboard visit; a count reads at most 10 logs, the personal log first), `notifications/year_review_{year}` (24 Dec 10:00 local, server) and `users.yearReviewNotice.{year}` (`sent` / `below`, server-marked so later runs skip them); dev: `?review-date=YYYY-MM-DD` → `ML__review_date` |
| Tracking      | **all tracked** (default for active logs) · some untracked (that log has no buddy, month review or no-spend check, and is left out of luck, entry rolls and the year review and its pop-up count) · **archived** (untracked by default; archiving clears a choice to track it, a choice to untrack survives unarchiving) · archived but turned back on · **every log untracked** (no buddy anywhere; the review keeps only the slides that aren't about spending)                                                                                                                                                                                                                                                                                                                                                                                                                      | `users.logTracking.{ledgerId}` (`true` / `false`, only when it differs from the default; owner-written) with `users.archivedLogs` (`src/utils/trackedLogs.ts`, `functions/src/trackedLogs.ts`); set in Manage, /me#tracking and on each /me "my logs" row                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Device        | **first visit** · returning · stored theme / dismissed tips / stats category sort / fixed costs & one-offs put in stats graphs (left out by default) / payments hidden in a log / friends order (**none**: list waits for the server)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `ML__*` keys in browser storage (e.g. `ML__stats_category_sort`, `ML__stats_show_fixed`, `ML__stats_hide_payments` (`1`: loans and paybacks left out of the stats graphs; **none**: in), `ML__friends_order_{uid}`, `ML__last_page_{uid}` (the dashboard or log `/` reopens for that account; **none**: `/dashboard`), `ML__show_payments_{ledgerId}` (`0`: payments hidden in that log's entries list; **none**: shown), `ML__importShared_{ledgerId}_{source}` (an import's source categories split with a log that splits costs; **none**: every category just mine), `ML__disclosures`: which `[+]` blocks are open, by id)                                                                                                                                              |
| Push          | **web (no push)** · native, push off (default) · push on · **blocked in phone settings** · evening reminder on (default) / off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `users/{id}/devices/{installId}`, `ML__pushOn`, `users.notificationPrefs` (what is pushed; the inbox gets everything), `users.checkInReminder`, `users.checkInReminderDueAt` (server-booked), buddy `streak.lastDay` / `remindedDay` (server-only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Presentation  | phone width · desktop · **night shift** · **native app (Capacitor)** · **mono charts** (default: theme chart colours) · **UI size S / L** · **text size S / L** (default: M) · **winter snow off** (default: on, 21 Dec – 21 Feb, northern hemisphere: saved city, else account or device timezone; the Display switch shows only then; share cards drawn then snow too)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `data-theme`, `data-charts` (`ML__display.charts`), `data-ui-size` (`ML__display.uiSize`), `data-text-size` (`ML__display.textSize`), `ML__display.snow`, `isNative()`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## Flows

For each flow: the accounts to walk it as, and the things to look for besides "it works".
On every screen, check it at phone width and in night shift.

### F1. Sign up → welcome wizard → Home

As: a new email from `/login`, then `fresh@test.com` (opening any page should land on `/welcome`).

- Every wizard step (name, location, display, currency) can go back and forward; a reload mid-wizard resumes at the right step.
- Location: city search sets the timezone; skipping the city still lets them continue.
- After the last step they land on Home (`/dashboard`), not on `/welcome` again, and no "set your default currency" prompt appears.
- The personal log exists, in the currency they picked.
- Currency step: no list of common currencies anywhere, so nothing suggests they're the only ones. The default
  picker offers just its guess and whatever's added below, plus search; "add a currency" lists nothing and opens
  straight to its search line. "other currencies" starts empty (optional). Skipping it saves only the default, so every currency picker offers just that one, plus search. What's added is saved with the default first (`users.currencies`) and offered by every picker.
- Nothing on Home assumes they have logs, friends or finds: look at every empty drawer and section.

### F1b. Trying it as a guest, then saving the account

As: a private window, signed out.

- "Try without an account" (landing hero, and below the forms on `/login`) goes to `/welcome`; the wizard and
  personal log work as for a new account. Invited visitors (an invite landing, or `/login` on the way to an
  invite) aren't offered it.
- Home shows the guest banner above everything; `/me#account` shows the save form and sign out, no email,
  password or delete actions.
- Add friend, the friend code (yours and "add by friend code"), the invite link, gifts and inviting friends into a log open "save your account" with the form.
- Opening an invite link (friend, social log, financial log) shows "save your account to accept" instead.
- Signing out asks first, saying everything they've logged will be lost.
- Back on `/login` (e.g. through the browser history) a guest sees the save form, "keep going as a guest",
  and "sign in to another account" (through the sign-out warning), never the sign-in forms. Starting as a
  guest again reuses the same guest and user doc. Guests can't join someone else's social log (rules).
- Saving from the create wizard's friends step reloads the page; the half-made log comes back
  (`ML__create_log_draft`, for an hour, dropped once read or once the log is created).
- On an invite page signed out, the header's "Sign in" carries the invite along like the page's own buttons,
  so guest mode isn't offered there either.
- A guest idle for 30+ days is listed by the daily cleanup (`functions/src/accountCleanup.ts`), as is an
  account whose email was never confirmed, idle 30+ days, with no friendships, requests or shared logs.
  Nothing is deleted automatically: an admin deletes each one from `/admin` → account cleanup, and the
  server checks it again first (someone who came back or made ties since is kept).
- Saving with an email that already has an account says so and keeps them a guest. Saving with a new one
  reloads as a normal, unconfirmed account (the banner's gone, same logs), and the confirmation email arrives.

### F2. First visit to the personal log (tour)

As: `empty@test.com` with `?fresh-device`.

- Home shows the nudge toward the personal log; following or dismissing it hides it on another device too.
- The tour runs once on the empty personal log, can be skipped, and doesn't return after a reload.
- First entry: the new-entry tip and editor tips run in order; the empty month, budget and stats views make sense before and after it.

### F3. Signing up through an invite

As: a new email through each invite link (friend, social log, ledger), signed out first.

- The landing page explains what they were invited to, and the sign-up bar keeps the invite through sign-up.
- The wizard carries `?next=` and ends on the invite, not on Home.
- Friend invite: Alice becomes a friend straight away; both see it. Log invites: they join the log and it shows on Home.
- Repeat as `empty@test.com` (an existing account opening the link) and as Alice (her own link).

### F4. First group log

As: `empty@test.com`.

- Create a social log from `/create`; check the empty log page before the first post.
- First post, first comment, first reaction: tips, empty states and the notification inbox.
  The first-post tips show once per account (`users.tutorials.firstPost`, set when the
  new-post tip is dismissed, the editor is opened from it, or a post is saved); reload or
  sign in elsewhere and they stay gone.
- Joining someone else's log (via F3's link) as someone with no other logs.

### F5. Returning after a long gap

As: `lapsed@test.com`.

- Home and the personal log open on the current, empty month without errors or misleading "over budget" leftovers.
- Old months, stats and the buddy still make sense; no tour or nudge reappears.
- Opening a financial log shows the "new: category emoji" pop-up once (an account from
  before category emoji: `users.tutorials.categoryEmojiIntro` unset). It's recorded when it
  opens, so a reload or another device never shows it again; "Pick emojis" opens the
  categories window. Accounts made since start with the flag set, so `fresh` and `empty`
  never see it; neither does anyone while a log's tour or the sublog intro is opening.
- Home shows the "new: every currency" pop-up once (an account from before the welcome wizard asked for
  currencies: `users.tutorials.currenciesIntro` unset), after Home settles and nothing else is open; never on a
  log, so it can't stack on the category emoji pop-up. It's pre-filled from her logs (each log's currency and
  the last two months' spending) and this device's last post currency. Save writes `users.currencies`; close
  keeps pickers on the common ones. Recorded when it opens. `fresh` and `empty` never see it (set at sign-up).
- Home opens the "split costs" slides once (an account from before split costs: `users.tutorials.splitIntro`
  unset), once Home has settled and nothing else is open (it waits for the currencies pop-up). Recorded when they open, so a
  reload or another device never shows them again; Manage → split costs → "how splitting works" opens them any
  time, without the "introducing" slide. `fresh` and `empty` never get them on Home (set at sign-up). On a PR
  preview (`VITE_FIREBASE_ENV=preview`) they open on every page load, for any account, and are never recorded,
  since previews share the production database.
- Home opens the "one-offs" slides once (an account from before one-offs: `users.tutorials.oneOffIntro` unset), after
  the split costs slides (it waits while any other sheet is open). Recorded when they open. A one-off's badge tip (the "?" in the form, the 1× in the list) links to them any
  time ("how one-offs work"), without the "introducing" slide.
  `fresh` and `empty` never get them (set at sign-up): they meet one-offs through [1×] and the badge's "?". On a PR
  preview they open on every page load, like the split slides, and are never recorded.
- Home opens the "goals" slides once (an account from before goals and goal circles: `users.tutorials.goalsIntro`
  unset), after the one-offs slides (it waits while any other sheet is open). Recorded when they open; nowhere else
  opens them. The last slide's "Set a goal" opens the new-goal wizard on /goals. `fresh` and `empty` never get them
  (set at sign-up). On a PR preview they open on every page load and are never recorded.
- On the 1st–3rd after an empty month the buddy banner doesn't offer a month review; it only asks when last month had entries.
- Nothing that counts "since your last visit" overflows or reads oddly after months.
- With push on, the evening reminder stops once their last check-in is over a week old, and resumes after their next visit.

### F6. Spectator and signed out

As: signed out, in a private window.

- `/g/:id` for a public log, every landing page, `/about`, `/privacy`.
- Every action that needs an account leads to sign-in and back to where they were.
- A log whose creator set Manage → "who can see it" (`log_groups.visibility`; none = anyone with the link):
  - "People signed in": signed out, "This log is private" offers sign-in and comes back. As a **guest** it asks them to save their account. An account (`empty@`) sees it as a spectator.
  - "Only members": everyone but members gets "Only its members can see it".
  - Its creator (Alice) sees the three choices; another member (Bob) sees the setting, read-only.
- Manage → "invite link": any member can copy it; only the creator can reset it, after which the old link says "This invite link doesn't work".

### F6b. Friends on a profile

As: two personas who are friends (the seed's Alice and one of hers), signed in in two windows.

- By default `/u/:id` shows no friends section to others; the owner sees "hidden from others" with a link to `/me#friends`.
- Switching on "Show my friends list on my profile" makes avatars (no names) appear on the profile for others, live; hovering one opens the peek.
- The friend switching off "Appear in other people's friends lists" drops out of that list; switching it back puts them back.
- A shown list with no friends reads "no friends to show yet".

### F6b2. Adding someone by friend code

As: Alice, then Erik, signed in in two windows.

- `/me#friends` starts with "add by friend code", then "your friend code" (a copy field, `A11C-E000`, with "new code"), then "invite someone new" (the invite link, for people not on moneylogs yet). The dashboard's dashed "+ add" opens the same code fields in an "add a friend" sheet, with a link to the invite link.
- Alice types `er1k 0000` (any case, spaces or dash): Erik's avatar and name show with "send request". Sending makes it a normal request: Erik gets the notification and answers on `/me` or his profile. Typing Erik's code again shows "request sent"; once he accepts, "✓ friends".
- If Erik asked first, Alice's lookup shows "accept" instead.
- Her own code says "that's your own code". A code that isn't 8 letters and numbers says so without asking the server; an unknown or retired one (after "new code") says "No one has that code". A code of someone who blocked her, or whom she blocked, reads the same.
- Unconfirmed (`fresh@`) or guest: both fields ask to confirm the email / save the account first.

### F6c. Inviting friends into a log

As: two personas who are friends (the seed's Alice and one of hers), signed in in two windows.

- In `/create`, a log with room for more than one person gets an optional "Friends" step before Review; a
  log for just you skips it. Review lists how many friends will be invited.
- In a log's invite modal (social and financial), friends already in the log aren't listed; ticking stops at
  the spots left; sent friends show "invited".
- The friend gets "X invited you to Y" in their inbox (and push, and the daily email by default); it opens
  the log's join page, and joining removes the invite from their inbox.
- With no friends (e.g. `empty@test.com`), the step and the modal say so and link to `/me#friends`; the
  share link still works as before.

### F6c2. Confirming an email before reaching out

As: `empty@test.com` (unconfirmed), with Alice signed in in another window.

- On Alice's profile, "Add friend" opens "confirm your email" instead of sending; nothing reaches Alice.
- `/me#friends` shows "Confirm your email address to get your invite link" and a "confirm email"
  button instead of the link. Gifting and inviting friends into a log ask the same way.
- Answering a friend request, opening someone's invite link and joining a log from its invite page
  all still work unconfirmed.
- "Resend link" sends a new email (the Auth emulator prints the link in its log). Open it, then
  "I've confirmed" closes the modal, and the invite link appears without a reload.

### F6d. Pokes and cheers

As: two personas who are friends (the seed's Alice and one of hers), signed in in two windows.

- On Home, tapping a friend opens a menu: poke, cheer ▾ (preset words), profile →. Their profile has the
  same poke / cheer beside "Send a gift".
- Mashing poke shows "poked ×N" and sends one write a moment after the last tap.
- The friend's Home shows a bouncing "!" over the sender's avatar, live, and the sender moves to the
  front of the list. Tapping "!" opens a speech bubble ("poked you ×N · <cheer>"); closing it deletes it.
  No inbox entry, push or email.
- Unfriending clears anything waiting either way; unread ones expire after 14 days.
- With no friends there's nothing to show: the list's empty state is unchanged.

### F6e. Sublogs

As: Alice (seeded with "business" and "bali 2026" as sublogs of her personal log; Bob is in the trip but not
in her personal log), then Bob, then a new-user persona for the first-run case.

- Personal: stats show **business** and **bali** with the box-in-box mark and "↳ name ›"; the month total,
  budget meter, breakdown and charts include them; last month includes business too (it was linked for all months). The entries view has a
  "↳ business · N entries" row on each day it had spending, counted in the day's subtotal, and the add form
  doesn't offer the linked categories (a hint links to them instead).
- Bali: the footer pinned under the entries says her spending counts as bali in personal. Only Alice's share of each bali
  expense counts, whoever paid, not Bob's share (payments, like Bob's USD 200 payback, never count). As Bob, the same line doesn't name her personal log, and his entries stay out.
- Home: business and bali hang under personal on a tree line; as Bob, bali is a card of its own.
- The intro ("what's a sublog?") opens by itself once, on Home, for anyone who has logged before (in a log
  besides their personal one, or an entry in it). As `empty@test.com` it waits until after their first entry.
  If they reach sublogs another way first, it opens instead on the wizard's "part of another log?" step,
  over the Manage link form, or on first visit to a sublog or parent (after the ledger tour). Its link
  replays it.
- Link a log from Manage (try "all its months", and a shared parent: others in both logs get a "your spending
  now counts" notice), then unlink it: past months keep their totals and the line becomes an ordinary category.
  Deleting a sublog keeps the parent's history the same way.
- Empty case: a new persona's wizard step lists only "no, it stands alone" and their personal log; a log with
  no sublogs shows none of this and makes no extra queries.

### F6f. Pulling spending into a post

As: Alice (in a group log, with entries today in more than one of her financial logs and in two currencies),
then `empty@test.com`.

- In the post editor, "pull from logs" lists what Alice spent on the post's day, grouped by log, all
  ticked. ‹ › steps the day. Her own entries show in full; in a log that splits costs, an expense split
  with her shows her share, whoever paid it ("dinner · food · my share of 3,000 JPY — 1,500 JPY"), and an
  expense that's just someone else's, a payment (loan or payback) or money in never shows.
- Untick one log, add the rest: a bold line per log and a list line per entry are appended to the post, and
  the totals are added to the amount rows (a new row per new currency; a lone untouched 0 row is replaced).
  The post then shows each currency ("1,700 JPY · 12.5 CAD") and so do the day and week banners.
- Reopen the picker: entries already in one of her posts in this log are unticked and marked "already in a post",
  including posts far enough back that the page hasn't loaded them.
- Edit the pulled lines and the amount rows freely; nothing links back to the ledger. The row calculator reads
  the pulled "- ramen · food — 1,200 JPY" form, counting only the amount after the em dash. It adds a row
  only for one of her own currencies (`users.currencies`): "5 EUR" adds nothing if EUR isn't hers, and a bare
  "$12" becomes a row in her only dollar currency (none if she has two). "$30 HKD" is never read as her "$30".
- Close the editor before posting and reopen it: the text, amount rows and pulled marks come back together.
  Sign out, or sign in as someone else on the same browser: the unsent draft is gone.
- Empty case: a fresh persona has a personal log, so the button shows, and the picker says "nothing logged in
  your logs on this day". Someone with no financial logs at all sees no button.

### F6g. Reporting and blocking

As: Alice and Bob, members of the same group log (seeded), signed in in two windows; then `empty@test.com`.

- As Alice, the ⋯ on Bob's post offers "report post" and "block this person"; her own posts keep edit / delete.
  Bob's comments get a small ⋯ in their name line; hers don't. Bob's profile ⋯ offers report profile and block
  (plus unfriend if they're friends). Your own profile has no ⋯.
- Report: pick a reason (and a note, optional), send. "Thanks for telling us" offers to block Bob too. The report
  shows in /admin → reports with an excerpt, and the Functions emulator logs the email (or it's sent to
  `MODERATION_EMAIL`). Delete content or dismiss there; other reports on the same thing close with it.
- Block Bob: they stop being friends, his posts and comments in the shared log fold to one dotted line each
  ("show" opens just that one), notifications from him drop out of the bell, and his profile shows only unblock.
  /me#friends lists him under "blocked".
- As Bob: adding Alice, opening her invite link, inviting her into a log, and joining a log she created all fail
  without saying why. Commenting on her posts still works, but she isn't notified.
- Unblock from /me or his profile: everything shows again; they're not friends until one asks.
- Empty case: as `empty@test.com` (no friends, nothing blocked) none of this shows except the ⋯ on other
  people's posts. Guests can report and block too.

### F6h. Year in review

As: Alice (seeded with entries from January on), on a dev build, with `?review-date=2026-12-24` once (it sticks in
`ML__review_date`; `?review-date=` clears it). The functions take the same date in the emulator.

- Before: with `?review-date=2026-12-23`, no card on the year's stats, no pop-up, and `?review=2026` does nothing.
- The dashboard pops up "your 2026 in review" after any gift waiting has been answered. "Take a look" opens the
  slides over the dashboard; × just closes it. Either way it doesn't come back, on this device or another.
- The slides: a moment of dots while the server builds the review, then hello → … → that's 2026. Tap the right of a
  slide or Next to go on, the left or back to go back. Slides with a card have "share this"; the last slide lists every
  card. A card opens in the share sheet (‹ back to the slides), with % | amounts on the two pie cards.
- Any financial log's stats, any of week | month | year, in 2026 (or January 2027) → "your 2026 in review" under the
  summary, fresh until the review is first opened; then a quiet "2026 in review" button under "share today" (and
  "share december" on a month), by the total on phones and under the buddy on wide screens.
- The dashboard: a fresh "your 2026 in review" row under the buddy banner (also after × on the pop-up), then a quiet
  "your 2026 in review ›" once opened; gone from 1 Feb. Not for `empty@test.com`.
- The push: run `notifyYearReview` in the Functions shell on 24 Dec, 10:00 or later in Alice's zone; an inbox item
  "your 2026 in review is ready" links to `/dashboard?review=2026`.
- Empty case: as `empty@test.com` (no entries this year), no pop-up and no push; the stats card still opens a short
  review (hello, then that's 2026: the total slide needs something spent).
- Untracked: untrack Alice's personal log (Manage → "tracked", or /me#tracking), reopen the review: it's rebuilt
  without that log's spending. Track it again and it comes back.

### F6i. Splitting costs

As: Alice and Bob in two windows (seeded: `bali 2026` splits, and Alice's personal log splits with "Mum"), then
`empty@test.com` for the first-run case. Spec: `docs/design/screens/S15-split.md`.

- `bali 2026` → balances: Alice is owed USD 80 by Bob. To settle up lists "Bob → you"; "everyone" shows +80 / −80;
  payments has Bob's USD 200 payback. Her inbox has his `payment_recorded`. Bob sees the same from his side.
- Entries: as Alice the surf lesson reads "just Bob's" (as Bob, "just mine"), the scooter "÷ custom". Bob's payment reads "Bob paid you" in the list.
  The title bar eye (wide) or the ⋯ menu (phone) hides payments on this device only, and the day's total stays the same.
- Settle up as Bob for the USD 80: the amount is pre-filled. After saving, both see "all square", and the month's total
  across both of them doesn't change. Delete the payment from payments and the balance comes back.
- Add an entry as Alice: the chip reads "÷ you and Bob · … each". The split sheet's shares and amounts work, "amounts"
  only accepts a sum equal to the entry, and "just mine" is there only because she paid. Changing the log's
  proportions in Manage sends Bob a `split_changed` and leaves older entries as they were.
- Personal log: balances show Mum owing CAD 77. The add form has "paid by [you ▾]". Pick Mum: "[half each ▾]"
  follows with what Alice owes her, and Alice's half counts in its category straight away (the row shows her half,
  "paid by Mum · of …" beside it). "all mine" makes it all Alice's: she owes Mum all of it. Pay Mum back: the total doesn't move. Lend Mum something,
  then record her paying it back: neither is spending. In Manage, Mum can't be removed until she's square.
- Leave `bali 2026` as Bob while he owes: the confirm warns, and leaving still works. Alice's balances keep him as a
  former member, and she can still record his payment.
- Stats: payments are in no graph. A split expense counts by share: as Alice, the surf lesson she paid ("just Bob's") is none of her spending.
- Empty case: `home` (splitting off) has no balances view and nothing new in the form. As `empty@test.com`, turn
  splitting on in the personal log: the people list shows with its empty name field. Balances say all square until
  someone is added and something is logged.

### F6j. Goals

As: `empty@test.com` for the first-run case, then any seeded user with a few months logged. Spec:
`docs/design/screens/S16-goals.md`.

- Home: with no goals, the "goals" section is one line and "+ new goal", under "now" (wide: at the top of the right
  column). "+ new goal" opens the wizard on `/goals`; closing it leaves `/goals` without `?new`, so back doesn't
  reopen it.
- Wizard with only the personal log (`empty@`): there's no "log" step (count · when · limit · check). Seeded users
  with several logs start on "log".
- Keyword: typing `coffee OR cafe` previews how many entries match since the 1st two months back, with a few examples.
- A percentage is greyed out for "rest of this month" and own dates. For "next month" it asks what it compares with,
  shows what that period came to ("… so far" while it's still running) and the limit it makes. Nothing spent then:
  Next stays off.
- The nav's logs row gains "goals" (flag icon) once one is open, and drops it when none are.
- Saved goals show on Home (up to three, soonest ending first, "N ›" to all) and on `/goals` with the meter and pace
  tick. Log an entry that counts toward one and its % moves without a reload. Tapping it on `/goals` opens the check
  step to change or delete it.
- On a shared log the goal counts everyone's spending, and nobody else sees it.
- Ending (needs the functions emulator): set a goal on own dates ending today. Tomorrow the row reads "ended · late
  entries still count today", and an entry logged for today still counts. After midnight at the end of tomorrow, in
  your zone, the next hourly `closeGoals` moves it to "past" with ✓ met / missed, and the inbox has `goal_ended`
  linking to `/goals`. Its check step no longer opens. A goal on a log you've left ends "ended with its log".

### F6k. Goal circles

As: two seeded users who are friends (the functions emulator running, for the callables and the % mirror). Spec:
`docs/design/screens/S17-circles.md`.

- First run: /goals has a "circles" section that says what a circle is, with "+ new circle". Home shows nothing for
  circles until there's an invite or one you're in.
- "+ new circle" (or `/goals?circle=new`): circle (name, days) · rhythm (every day / a weekday) · friends · goal
  ("Which goal?": an open goal of yours with exactly those days, or "a new goal…" for the goal steps with the days
  fixed; first run, with no goals for those days, goes straight to the goal steps) · shown (your label, with a preview of what the others see and what
  they never do) · check. Starting opens `/c/:id`. With no friends the friends step says so; starting alone is fine.
- The invitee sees an "invite" row on /goals and Home. `/c/:id` shows who asked, the days, the rhythm and who's in
  it (names and labels, no %). "join with a goal" runs goal · shown · check; "not now" drops the invite.
- One goal in two circles: start a second circle with the same days and pick the same goal. /goals shows it once,
  "· in one, two"; its sheet has no "change" on when and no delete. Leave one circle: it's still in the other. Leave
  both: it's an ordinary goal again. `/c/:id` shows "your goal" under your row; ⋯ → "see my goal" opens its sheet.
- In the circle: on a check-in day "how's it going?" asks for a mood and a line; posting puts the face in a bubble
  over your avatar and a line in the talk. Members show their %, the pace tick and on track / ahead of pace / over;
  log an entry that counts and your % moves for the others without a reload. Nobody sees amounts, currencies, the
  log or what counts.
- Talk: send a message; tap someone's row to cheer them on (⋯ → "cheer everyone on…" for all). Tap a message to react
  (♡ ✓ ☆ (っ)), cheer its author on, or delete your own. ⋯: invite friends (N of 8), change what others see, see my
  goal, rename (the creator only), leave (your goal stays as your own; you drop out of the list).
- Before its first day: a "starts in N days · fri 1 jan" card, rows with "ready" and no meter, no check-in and no
  cheering; the talk is open ("Say hello while you wait.").
- Someone else's message: report it, or block its author (their messages fold behind "show"; neither of you hears
  about the other's). ⋯ → "mute notifications" stops the talk notes and the evening reminder.
- Notifications: an invite (push + email); what's said, as one unread note per circle that counts up (only the first
  pushes; opening the circle reads it; cheers say nothing); "how's it going?" at 19:00–21:59 local on a check-in day
  you haven't answered; and how it came out, once every goal has closed. All four sit under /me → notifications →
  "circles".
- 30 days after the end the talk and any open invites are deleted; the members, %s and outcomes stay, and the talk
  says it was cleared.
- A circle you're not in (or have left): `/c/:id` says it isn't open to you.

### F7. Leaving

As: any persona (then reset it).

- Leaving a shared log (Manage → "leave…", then confirm): it drops out of Home and `/me` straight away. A social log
  that anyone can see opens to them as a spectator; a members-only log or a ledger shows "no access". Their posts,
  comments and entries stay under their name; reactions, scheduled payments, and the log's achievements and inbox
  items go. Bob leaving Alice's log changes nothing for her but the member list. If its creator leaves, the confirm
  names who takes over (the longest-standing member). No leave option for the last member, or on the personal log.
- Deleting the account from `/me` signs them out cleanly; their posts in shared logs show as "deleted user".

## Walkthroughs (Playwright)

`npm run e2e` walks the automated flows in headless Chromium: F1 and F3 so far, in
`e2e/F<n>-*.e2e.ts`. Each one runs on a phone-sized screen, once in each ink (day and
night shift), and takes a screenshot at every step. When it finishes, open
`e2e/.output/index.html` to review all the steps side by side. The page also lists any
console errors. A green run only proves the flow completes; the screenshots are where
UX problems show up.

- Needs the emulators running with the functions built. It seeds them if they're empty and
  starts its own dev server on :5174, forced onto the emulators.
- Every request outside localhost is dropped, and any attempt to reach production Firebase
  fails the walkthrough. So does an uncaught error on the page.
- Accounts a walkthrough signs up are deleted afterwards, so runs don't fill Alice's logs.
- A flow that fails on a known bug is marked `it.fails` with a comment. Once the bug is
  fixed it turns red, as a reminder to drop the marker.
- To add a flow, copy one of the specs: `openWalkthrough("F4a-…", title, variant)`,
  `w.step("name")` at each screen, `w.done()` at the end. The shared steps (sign up, sign in,
  the wizard) are in `e2e/support/flows.ts`.

## Before shipping a feature

- [ ] Which dimensions above does it touch? Say so in the PR description.
- [ ] Walk the flows that cross it as the new-user personas, not only as Alice: `npm run e2e`
      for the automated ones, by hand for the rest.
- [ ] Empty states: what does it show with nothing at all, and with exactly one item?
- [ ] First visit on this device (`?fresh-device`), phone width, night shift.
- [ ] If it adds a new user field or `ML__` key, add it to the state dimensions table.
