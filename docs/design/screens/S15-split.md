# S15 split costs: Manage, entry form, entry rows, balances, settle up

Source: the "split costs" mockups canvas (https://claude.ai/artifact/Xa84MQcTccg9PGepkZ1KRQ), made after the audit
(2026-12). Its boards aren't exported to `../boards/`; the canvas is the markup reference. Built in PRs #418 (engine),
#419 (settings), #420 (entries) and #423 (balances). The copy below is what shipped. Where the canvas wording differs,
the code wins.

## Decisions made in review (these win over the notes below)

- **Opt-in, per log.** Manage has a "split costs" switch that is off for existing logs. The create wizard offers it for
  shared logs. Turning it off pauses splitting: entries logged while it's off are stamped `paused`, so nobody owes
  anything for them, and the balances so far stay.
- **The payer is always the entry's author.** Nobody can log that another member paid. The only exception is a person
  without an account: the "paid by" row in the add form can name them (`entry.paidBy`).
- **Your share, whoever paid** (Dec 2026; replaced the first cash model). Each member's spending is their share of a
  split expense, in its category, on its day, whoever paid. A refund comes off by the same shares. A share of a person
  without an account is nobody's spending. Payments (paybacks and loans) are never spending: they only change what's
  owed. The month summaries count it this way (`memberEffects`); `rebuild-split-months.ts` rebuilt the older months.
- **Order of proportions.** "Just mine" comes first, then the entry's own split (equal, shares or amounts), then the
  category's default, then the log's proportions, then equal. In a solo log, the default is the payer alone, and an
  entry a person paid for defaults to half each.
- **Defaults apply forward.** Every entry stores the split it was logged with. Changing the log's or a category's
  proportions never moves what's already logged. Any member can change them, and the others get `split_changed`.
- **"Split from".** It defaults to today. It can't go earlier than the 1st of last month (`earliestSplitSince`, also
  enforced in the rules). Anything older gets recorded as a payment.
- **People without an account** (`ledger.people`, ids `p-…`) can be added in any log, including the personal one.
  Only the log's members see them. A person who still owes or is owed money can't be removed ("Settle up first").
  Removing someone only marks them `removed`, so old entries keep their name. If their balance reopens, they come
  back to the list with "put back".
- **Balances are per currency, with no conversion.** Each currency settles on its own. Either side can record a
  payment, which is an entry (`kind: "payment"`, category `__payments`, `from`/`to`).
- **Leaving with a balance.** Leaving shows a warning but is still allowed. The person who left stays in the balances
  as a former member ("someone who left" when no entry of theirs gives their name), and a payment can still name them.
- **What ignores splits.** Sublog roll-ups leave payments out and don't use splits. Stats "by person" stays by payer.
  Refunds reverse with the same proportions. Income is never split.

## Notes

1. **Manage → split costs.**
   - The switch reads "split costs between members" in a shared log and "split costs and lend money" in a solo one.
   - Once on: a "split from" date, then a note on how far back it can go.
   - In a shared log, the proportions follow: equal, or a number per person (0 leaves them out). A note says who gets
     a notification when they change.
   - "People without an account" (N of max) lists each person with their balance in words, plus rename / remove. Below
     the list are a name field ("e.g. Grandpa") and Add. The list shows whenever splitting is on or anyone is in it.
2. **Category default.** Categories → a category → "split": the log's proportions (named), or its own.
3. **Entry form.**
   - An entry that isn't split looks as it did before split costs (split costs review): the only addition is `[÷]`
     beside `[↻]` at the top right of the add form, and beside Save when editing. It opens the split sheet.
   - **Paid by** (Dec 2026): once the log has someone else who could have paid (a person without an account), a line
     under the date reads "paid by [you ▾]": you, the log's people, then "someone new…" (opens the sheet on "who
     paid?"). Pick someone else and a second inline select follows: "[half each ▾]" (the default's words), "all
     mine" or "custom…" (opens the sheet), then the effect: "You owe Mum 15 CAD. Your 15 CAD counts as your Food
     spending." A log with nobody else in it keeps the form as it was, `[÷]` only.
   - A split picked by hand while you paid: a dotted chip where a repeat's goes, "÷ custom" or "just mine", with ×
     back to the log's split. `[÷]` stays pressed while a payer or split is set. An entry on the log's split (a
     stamped default included) shows no chip; the paid-by line says who paid, so it has no chip either.
   - **Split sheet:** first "paid by" (you, the log's people, then "someone new…"), with a one-line effect: "You owe
     Mum CAD 23. That's your share, and it counts as your spending." Then equal | shares |
     amounts (sub-choice segmented), a check row per participant with their share at the right, and "+ someone new"
     under them. With amounts, the foot reads "adds up to USD 120 ✓". Then "just mine · nobody owes anything for it"
     if you paid, or "all mine · Mum paid for you" if someone else did (you owe them all of it). At the bottom are where the default comes from and "Use the default". Nothing about
     the entry saves until Add or Save.
   - **Someone new** is added in the sheet, by name, in place (a taken name or a full list says why): from paid by
     they become the payer; from "+ someone new" they're ticked into the split. In a log nobody else is in yet, `[÷]`
     still shows when someone can be added (the log's own forms; not search or balances): that's the loan flow.
4. **Entry rows.**
   - A "÷ custom" mark, or for an entry its author kept to themselves, "just mine" on your own and "just Bob's" on
     someone else's (their profile name; "just theirs" while it loads; a former member by the name on the entry). And
     "paid by Mum".
   - Payment rows read "you paid Mum" or "Bob paid you". The amount carries the sign of the cash: paying out adds, being
     paid back comes off.
   - The day's total keeps payments even when they're hidden.
5. **Show payments.** Payments show in the entries list by default. A per-device switch per log
   (`ML__show_payments_{ledgerId}`) sits in the entries view's ⋯ menu on phones and in the title bar on wide screens.
6. **Balances view** (`/l/:id/balances`) is a fourth view beside entries | stats | search, only while splitting is on.
   - Headline: "you're owed USD 80" / "you owe …" / "you're all square", with "split since …" under it. The date
     follows the viewer's date-format preference (Display → date order), with the weekday, and the year only when it
     isn't this year. With the default (day month) it reads "split since tue 1 dec"; month-day gives "tue dec 1", and
     ISO "tue 12-01".
   - "To settle up · fewest payments": one row per transfer, "Bob → you USD 80", with Settle on the rows you're part of.
   - "Everyone": a table of +/− per person and currency, with former members marked ("· not in the log"). Under it:
     "+ is owed money, − owes."
   - "Payments", newest first (ten, then "Show all"; the right-hand column on wide screens): your own open the settle
     sheet to edit. With none: "None yet. Record one when someone pays
     you back, or you pay them."
   - With splitting off, a note points to Manage.
7. **Settle sheet** ("record a payment" / "edit payment"):
   - paid me | I paid, then who, the amount (pre-filled from the plan, and its hint says so), the date and a note
     ("bank transfer").
   - One line saying a payment isn't spending ("This isn't spending: it only changes what you owe…" / "This isn't
     income or a refund…"), plus
     "Bob gets a notification" for a member.
   - Editing adds "Delete payment".
8. **Stats.** Payments are never spending, so no graph holds them and there's no switch for them. (The first version's
   "loans & paybacks" switch, `ML__stats_hide_payments`, is gone; the key is no longer read.)
9. **Notifications.**
   - `split_changed`: push on, email off. One per log; a new change replaces the earlier one.
   - `payment_recorded` goes to the other member: push and email on. One per payment, named with the author's own
     display name, and never to someone who has blocked the author. Edits and deletes don't notify.

10. **Intro slides** ("split costs", the shared Slides window): what's new, turning it on, logging what you paid and
    the chip, balances, settling up, people without an account, and what counts as spending, drawn from the seeded
    examples. Home opens them once per account (`tutorials.splitIntro`, set when they open; new accounts have it set
    at sign-up), with an "introducing split costs!" slide first; Manage → split costs → "how splitting works" opens
    them any time. A PR preview build shows them on every page load and never records them.

## Empty and first-run

- **Splitting off** (every existing log, `home` in the seed): nothing changes anywhere, and there's no balances view.
- **Just turned on:** balances say "you're all square", with a line on how splitting works.
- **Solo log with no people yet:** once it's on, the people list shows straight away with its empty name field, so adding someone comes next. The proportions editor appears only once there are two participants.

## Seeded examples

- **Alice + Bob in `bali 2026`:**
  - equal by default
  - a surf lesson that's just Bob's
  - a scooter split 2 : 1 in shares
  - a USD 200 payback from Bob, which leaves Bob owing Alice USD 80 (and puts a `payment_recorded` in her inbox)
- **Alice's personal log with Mum:**
  - a CAD 150 loan
  - a CAD 50 payback
  - a dim sum lunch Mum paid for, half each
  - the result: Mum owes Alice CAD 77

## Done when

- The canvas boards match at 390px, and at 1440px where there's a wide board.
- It passes the per-screen checklist in `00-foundations.md`.
- It uses only design-system tokens.
- The visual tests in `src/features/ledger/split/__tests__/` (`SplitSection`, `SplitEntry`, `Balances`) are refreshed for anything restyled.
