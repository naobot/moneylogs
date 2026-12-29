# S16 goals: the goals page, its rows, and the new-goal wizard

Source: the "goals" mockups canvas (https://claude.ai/artifact/QafK7quQSaduPYjQq59urV), made after the audit
(2026-12). Its boards aren't exported to `../boards/`; the canvas is the markup reference. Built in PRs #459 (model,
math, rules) and the goals page PR. The home section and goals closing come after them. The copy below is what
shipped. Where the canvas wording differs, the code wins.

## Decisions made in review (these win over the notes below)

- **A goal is a one-time limit, not a budget.** It has a period (a month, quarter or year; the rest of one; or the
  person's own dates), what counts, and a limit. It ends once, with an outcome. Budgets repeat every month.
- **One log per goal.** Goals are private (`users/{id}/goals`), even on a shared log, where they count everyone's
  spending, like the log's budgets.
- **What counts:** the log's total (with an "everyday only" switch that leaves out fixed costs), one or more
  categories, or a **keyword**, matched like log search (`functions/src/entrySearchPlan.ts`: OR / AND / NOT / -,
  phrases). One-offs never count. Refunds come off. Payments and income never count. A goal is in one currency.
- **The limit is an amount or a percentage.** Only after picking "a percentage" does the person choose what it
  compares with ("the one before" or "the same time a year before"). Percentages need a whole month, quarter or year.
  A year's "one before" and "a year before" are the same, so it shows only one.
- **A wizard, not one pane** (goals review): log · count · when · limit (· compared with) · check. The log step is
  left out when there's only one log. "Compared with" is a sub-step that keeps the "limit" square lit.
- **Goals start this month or later**, last at most a year, and end within two years. At most 20 are open at once.
- **How it's going** is shown on the meter: the dashed frame is the limit, a tick marks how much of the period has
  gone by. Spending past the tick is "ahead of pace". Over the limit gets a heavy frame and an inverted %. An
  upcoming goal's frame is dotted. Past goals sit below, with dotted separators.
- **(2026-12-29) Goals and circles are separate.** A goal needs no circle, and one goal can be in several circles
  that have exactly its days. Its row's meta line adds "· in january, gently". Opening it keeps its days (no
  "change" on when), and in delete's place a line says "It's in january, gently and flatmates, so its days are the
  circle's. To delete it, leave them first; it carries on as your own." `/goals?goal={id}` opens a goal's sheet
  (a circle's "your goal" line).

## Notes

0. **Main nav.** While any goal is open (or on `/goals` itself), the logs row ends with a "goals" toggle that has
   the checkered-flag icon (`moneylogs-goal.svg`, in-house, on the home icon's 2.45 grid) and is lit on `/goals`.
   With no open goals it's left out, as social logs are once they end. `goal_ended` uses the same flag.
1. **`/goals`** (signed in). Striped title bar "goals · N open" with "+ new goal" (hidden at 20 open).
   - **open**: ending soonest first. Each row shows:
     - its sentence ("Eating out + Coffee under 80% of november"), with the % at the right
     - the period, plus the log's name when there's more than one log
     - the meter
     - one line: "84,200 JPY of 120,000 JPY · on track · 4 days left". It reads "ahead of pace" or "1,350 JPY over"
       when those apply, "last day" on its last day, and "starts 1 jan" for an upcoming goal (which shows no figures).

     Tapping a row opens the wizard on its check step, to change or delete it. A goal whose log can't be read any more
     says so and doesn't open.

   - **Empty:** "A goal is a spending limit for a while: a month, a year, or dates you pick. Count a whole log, a few
     categories, or anything a search finds." plus "set a goal".
   - **past**: newest first. Each row shows its sentence, then "✓ met" / "missed" / "ended with its log", and what was
     spent of the limit.
2. **New-goal sheet.** Black header "new goal · step N of M", with × to leave.
   - **log**: ChoiceCards, one per log ("just you" / "shared with N", with its currency). A note under them says goals
     are only yours.
   - **count**: total | categories | keyword.
     - Total shows the "everyday only" switch (on by default).
     - Categories shows `[x]` checks.
     - Keyword shows a "look for" field with the search hint, and a live count of what it finds since the 1st two
       months back, with up to three examples.
   - **when**: radio rows of presets with their dates at the right (this month, rest of this month, next month, this or
     next quarter, this year, rest of this year, next year), leaving out ones that start before this month and ones
     that come to the same dates. "my own dates…" opens from / to date fields.
   - **limit**: "an amount" (an Amount field, its currency pickable) or "a percentage". A percentage is greyed out,
     with the reason, outside whole months, quarters and years.
     Above the choices, a 1px "for reference, what counts came to" card gives a reference point whichever kind is
     picked. For a whole month or quarter it shows the one before ("december, the one before · 38,250 JPY so far") and
     a year before ("january 2026, a year before"); for a year, only the year before. For the rest of a month or year,
     or your own dates, it shows the last whole month, plus "at that pace, about 5,467 JPY over these 4 days". Nothing
     spent reads "nothing in JPY". Under a typed amount, the hint adds "That's 78% of december so far." (or "of
     november's pace" for the last whole month).
     When the log's record starts partway through a reference (its first month with any data, looking back a year
     before the references too, or the month it was made, whichever is earlier: imports can reach back further), that line adds "data from november · at november's
     pace, about 499,000 JPY for the year", from the whole months on record ("only data from december" with none yet).
     Under the card, "suggested limits, from november's pace": three 1px tiles, "same pace", "10% less" and "20% less",
     rounded to three significant digits, from the first reference with a whole month on record. Tapping one picks
     "an amount" and fills it in. A percentage of a partly recorded span is greyed out for new goals, with the reason
     ("only has data from november: pick an amount instead"); when every baseline is, so is "a percentage". An edited
     goal keeps its own baseline. The server's rules don't change.
   - **compared with**: ChoiceCards for each baseline, with what it came to ("… so far" while it's still running). Then
     "spend at most (%)" (80 by default), whose hint is "That's 30,600 JPY." When the baseline isn't over yet, it adds
     "It settles once that period is over." When nothing was spent then, it says there's nothing to take a percentage
     of, and Next stays off.
   - **check**: the sentence in bold, rows for log / counting / when / limit, each with "change" (it jumps back to that
     step). A percentage limit reads "80% of december · 30,600 JPY". "One-offs never count. You'll hear how it went the
     day after it ends, so late entries still count." Editing adds "delete goal", which asks first.
3. **When a goal ends.** A goal closes a day after its last day: at midnight after the following day, in the owner's
   zone (`closesAt`, stamped by `stampGoalClose`). A result can't change once it's written, so that grace day lets late
   entries count: yesterday's spending logged in the morning, members of a shared log in zones behind, and the month
   summaries catching up. Until then the row reads "ended · late entries still count today". The hourly `closeGoals`
   then works out how it went and writes `result` (met / missed, or void when its log is gone or they left it). A goal
   whose owner can't be read yet waits for a later run. Its spending is worked out from the log's entries (and its
   sublogs') at close, without writing anything, not from the stored summaries, which can lag a late entry. The deadline is worked out again from the goal's end and the owner's zone at close
   time (a moved end or a new zone the booking missed is rebooked). A goal edited while it was being scored is scored
   again next run. Once it closes it can't change, and it moves to "past". A goal on a log they've left gets no log
   title or category names in its notification. A void goal says why: its log isn't open to them any more, or (a percentage goal) its
   comparison period came to nothing ("nothing to compare with"). A relinked sublog counts once even while its old
   roll-ups are still being handed over, and membership is rechecked in the closing transaction.
   `goal_ended` lands in the inbox, as push, and in the email digest by default: "goal met: Eating out" / "goal missed:
   …", with "24,000 JPY of 30,000 JPY", linking to `/goals`. It's switched on or off under /me → notifications →
   budgets.
4. **Analytics:** `goal_created` / `goal_edited` (`scope`, `period`, `target` kinds) and `goal_deleted` (`open`).
   Never amounts, categories or keywords.
