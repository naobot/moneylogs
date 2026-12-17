# S1 nav + log strip · S2 financial log (entries), phone and wide

Source: the "moneylogs — small-screen UI audit" canvas (https://claude.ai/artifact/HmijpeUWFqhEpwjeG7nkh5). Boards are exported in `../boards/` as markup reference.

## Boards

- `boards/LedgerProposed.dc.html` — financial log · proposed
- `boards/SublogLedger.dc.html` — sublog · coffee fund (inside household)
- `boards/DesktopLedger.dc.html` — financial log · wide (1300px and up)
- `boards/DesktopLedgerMedium.dc.html` — financial log · medium (1000–1300px; was 768, moved up in the PR #336 review)

## Decisions made in review (these win over the notes below)

- The striped title bar sits flush on the view toggle (entries | stats): one unit, one shared 2px line.
- Keep one black bar: **today's** day header. Earlier days use a section label.
- Phone: month nav stays centred; the total is left-aligned (28px) and shares its row with the budget buddy (no frame or dotted line around the buddy).
- Budget meter is colour-coded by category by default, with the category on hover/focus; category names never appear as a legend (they're user-named, any length).
- Wide (≥1300px): month nav, total and budget meter in one row. Medium (1000–1300px): total + its caption ("62% of ¥ 78,000 · 4 days left") in one row, the meter on its own row below. Only one spending meter per layout.
- Both medium and wide: the aside holds the buddy and, under it, the breakdown pane (open by default).
- Sidebar: views, periods and sublogs as joined stacks with no headings, 18px apart, the first flush with the main column's top.
- Wide rows: edit (pencil) and delete (bin) icon buttons on hover. Entry rows: `min-height: 44px; padding: 10px 12px; line-height: 1.4` so multi-line notes don't crowd the borders.
- Entry form (PR #336 review): folds into the "[+] add entry" bar at every width, like the social log's "new post". Opened: [-] at the top left, where the bar's [+] was, then the date as text (a tap opens the OS calendar, no label), with the entry's tools (`[1×]` `[÷]` `[↻]`) across at the right, apart from [-]; category | amount, the note on its own row, then add (full width with its label centred on phones). Editing an entry on a wide screen keeps one row.
- Repeat this entry: `[↻]` at the top right of the open add form (spending only, not when editing) opens a sheet: **never | monthly | yearly**, the day (it follows the entry's date until one is picked), and the category as a fixed cost (a switch, or a sentence when repeating makes it one). Nothing saves there: a dotted chip (`↻ monthly · 6th ×`) shows what Add will do; Add logs the entry, then sets up the scheduled payment starting after the entry's day. The schedule lives under the category in Categories as before.
- Sublogs: nav chip `↳ coffee fund`; the sublog line in the parent is framed with the nested-frame mark; inside a sublog the crumb "counts as coffee fund in household ›" is a fixed footer.

## Search (2026-12, after the audit)

- A third view beside entries | stats (`/l/:ledgerId/search?q=`): the phone toggle reads entries | stats | search; on wide screens it's the sidebar's third view, with no period picked (search covers every month).
- On top, the listbox's `>` search line as a container (2px frame on sheet, 44px). It's focused on arrival when empty. The query follows typing after a short pause and lives in the URL.
- Under it, a caption line: the number of matches, and what they spent (refunds off, income left out) at the right.
- Matches are grouped by month under an 18px bold month name with its year, and each month's days look as they do on the entries view (rows edit and delete in place). At most 200 are drawn, then "show more".
- A word matches the note, the category's name, who logged it, the currency, "received" for money in, or the amount. Every word has to match.
- Operators (2026-12): `OR` or `|` takes either side; `NOT` or a leading `-` leaves matches out (`-12` leaves out that amount; a `-` inside a word, as in `new-york`, doesn't); `( )` groups; `"…"` is a phrase, its words together and in order inside one field (a note, a category's name…). Only uppercase `OR` / `AND` / `NOT` are operators. NOT binds tightest, then words side by side, then OR. A query of only exclusions shows everything else. A broken query is read as far as it makes sense (an unclosed bracket or quote closes at the end; a stray `)` or a dangling `OR` is ignored), never an error.
- Beside the search line from tablets up (under it on phones), a **category** select (2026-12): its name on the left in small muted text, a select on its right: on phones it fills the rest of that row, beside the search line it is only as wide as a category name needs (about 11rem, long names cut with …). "any category" by default, then the log's categories as the add form lists them, then Income and any archived category entries still sit in. It's part of the basic search, not advanced. Picked with no words, it lists every entry in that category; with words, only the matches in it. It lives in the URL as `?cat=`, beside the query and the dates, which it keeps; the count, what was spent and "nothing matches … in Groceries" follow it. The dates control shows once there's a search or a category.
- Under the search line, `[+] advanced search` (a Disclosure, folded by default, remembered per device). It opens four boxes, each a Field with a one-line hint: **all of these words**, **this exact phrase**, **any of these words**, **none of these words**. They write the search into the search line in its own operators (`veg "cafe latte" (tea OR juice) -rent`), so the line always shows how to type it. Typing in the line fills the boxes back in when they can show it; when they can't (two phrases, a NOT on a group…) the boxes stay empty under a note that typing in one starts the search again from the boxes.
- Under the boxes, a muted note for typing it yourself, the syntax in bold ink: `"veg box"` for a phrase, `tea OR juice` (or `|`) for either, `-rent` or `NOT rent` to leave out, `( )` to group; words side by side all have to match.
- Under advanced search, once there's a search (or a link brought dates), which dates are searched: a sub segmented control **all | year | month | dates** (all by default). A year or a month gets the stats view's `‹ period ›` stepper (back as far as the log's first entry, on to today, with "this year" / "this month" when you've stepped away). Dates are two date Fields side by side, **from** and **to**, either left open; a backwards pair is read the right way round. Switching keeps your place (a month's year, a year's days as dates; a past year's month is its December). The dates live in the URL beside the query (`?in=2026`, `?in=2026-11`, `?from=…&to=…`), under their own names so the entries and stats links aren't steered by them. The count, what the matches spent and "nothing matches … in 2025" all follow the dates.
- The add form's note offers your past notes in this log as you type (the post editor's floating list, with the category it was last logged under). Picking one sets the note and that category, never the amount.

## Canvas notes

What changed

1. Inversion budget: one active item per control, nothing structural. The page header uses the striped title bar (window chrome) instead.

2. Three surface tiers only: ground (paper, no frame) · card (sheet + 1px) · container (sheet + 2px).

3. entries | stats is a segmented toggle; week/month/year move onto the stats view.

4. Month total in display numerals; the category breakdown sits behind [+].

5. The entry form collapses to a dashed "[+] add entry" bar (dashed = editable). Press Play and tap it.

6. Day labels are caption text on a hairline rule, not inverted strips; rows get 44px.

Tweaks: density (comfortable / compact).

Sublogs

A sublog is its own financial log whose total counts as one line in a parent (here coffee fund inside household).

In the parent: a ↳ coffee fund chip right after household in the nav (smaller, no icon); a framed sheet row in the day's list with the nested-frame mark (a box inside a box), ↳ name, entry count and amount, opening the sublog; the same mark on its breakdown and stats line. Home hangs it under the parent's card on a tree line.

Inside the sublog: one muted line under the header, ↳ your spending here counts as coffee fund in household ›. Its own budget lives in the parent, so the total has no meter.

Also added to: stats (phone, wide), entries (wide, medium), home (phone, wide).

Carries over from phones

1. Striped title bar for page headers, with the kind and actions on paper labels.

2. Inversion budget: active items, today's day header, overlay headers. Nothing structural.

3. Surface tiers: one 2px container per view (here, the entry form); everything else on the ground or 1px.

4. Joined controls: the sidebar's views and periods become two framed stacks, not five separate boxes.

5. Month total in display numerals on the ground; dashed budget meter; textured category bar.

6. Designed inputs (C7, C9) and the 11px floor.

Stays as it is on wide screens

1. The three-column layout: sidebar · main · buddy.

2. Views live in the sidebar, not a segmented toggle.

3. ~~The entry form stays open: there is room for it in one row.~~ Superseded: it folds at every width (see decisions).

4. Row actions are icon buttons (edit, delete) shown on hover instead of a ⋯ menu.

5. Boxes (cards, menu items) still invert on hover, behind @media (hover: hover). List rows get a quieter hover: sheet + hairline, as on the coffee row.

## Done when

- Matches the boards at 390px and, where there's a wide board, at 1440px (and 1024px for the financial log).
- Passes the per-screen checklist in `00-foundations.md`.
- Uses only design-system tokens; anything retired in `design-system/clean-up.md` that it touches is replaced.
- Visual test added or refreshed for the screen.
