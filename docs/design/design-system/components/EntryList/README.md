# EntryList

The financial ledger: entries grouped by day, one row per entry.

**(2026-11)**

- **Day headers:** today's is a black bar (`today · thu 26 nov` · the day's total), once per list; every earlier day is a section label on a 1px rule. No more inverted strip per day.
- **Rows:** on the ground, no frame, split by `ink-faint` dashes (dashed = editable items). Bold category · note in `ink-muted` · bold right-aligned tabular amount. Phones: the note drops to a second line and the row's actions sit behind one 44px `⋯`; rows are at least 44px. Desktop: actions are icon buttons (pencil, bin) shown on hover, the hovered row on `sheet` with a hairline outline.
- **Columns (2026-12):** the category column is narrow (10ch; 14ch on big screens) so the note gets the room. A category name is one line: a long one ellipsises and, while its row is hovered or focused, slides across to show the rest (`Marquee`; under reduced motion it stays still and the full name is a tooltip). Phones ellipsise too. Sublog rows give their name column the drag-handle gutter so their count lines up with the notes.
- **Reordering (2026-12):** your own entries move within their day by a `⋮⋮` handle at the row's left, in room every row of the list leaves so categories stay one column. Desktop: the handle shows on hover or focus, like pencil and bin. Phones: `⋯` → reorder puts that day in reorder mode: handles on your rows, the `⋯` steps aside, and the day's header carries a `done` action in place of its total. Others' entries make way but have no handle. Moving to another day is still an edit of the date.
  **Consumer provides:** entries grouped by day, each with category, note, amount and currency.
