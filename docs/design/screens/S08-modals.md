# S8 modals: log actions, categories, budget wizard, import

Source: the "moneylogs — small-screen UI audit" canvas (https://claude.ai/artifact/HmijpeUWFqhEpwjeG7nkh5). Boards are exported in `../boards/` as markup reference.

## Boards

- `boards/ModalLogActions.dc.html` — S8 · log actions
- `boards/ModalCategories.dc.html` — S8 · categories
- `boards/ModalBudgetWizard.dc.html` — S8 · budget wizard
- `boards/ModalImport.dc.html` — S8 · import
- `boards/DesktopModal.dc.html` — S8 · modal on wide screens

## Decisions made in review (these win over the notes below)

- No dotted line around the budget buddy in the budget wizard.
- **The way out of a modal (Dec 2026 audit).** Every modal has the × at the right of its black header (`Modal.Header` shows it by default): it leaves without doing anything, like Escape or the backdrop. Hide it only where leaving isn't a choice.
- **Back to a previous view in the same window** (a category's detail → the list) is a "‹" before the title (`Modal.Header back`), plus "back" at the left of the footer. Never use "back" for leaving the modal.
- **The footer's left (secondary) button is named for what it does:** "cancel" leaves without doing the pending action (forms, confirms; not "Nevermind"), "close" leaves a window with nothing to confirm (log actions, invites, knick-knacks), "back" returns to a previous view in the window. "Not now" only where putting it off is a real choice (confirm email, the currency prompt). Way-out buttons are always secondary; the main action comes last.
- **Destructive confirms use the danger button** (3px frame): delete entry, post, account, log; unfriend.
- **Manage a log (rethought Dec 2026), top to bottom:** the log's name (18px, own case) with "rename" at the right and a muted "log group · 3 members · you started it" line; "who can read it" (social: members | signed in | anyone, then ✓ / × lines naming who that lets in; no join link, which lives in the invite sheet; "invite people" and "copy its address" as text buttons); the log's own settings (currency, sublogs); "just for you" with archiving as a switch ("hide from my lists"); then leave / delete as one-line rows under the 3px rule, each opening its confirm view (‹ back in the header). The full blast radius is on the delete confirm. **Wide screens (Dec 2026):** a 720px box. Down the left, a joined stack of the sections' names (the log's own included, read from the sections themselves), the one in view inverted, leave / delete under a 3px rule; a tap scrolls the column beside it. The header, the list and the footer stay put while the column scrolls. The leave / delete confirms keep the 450px box.

## Canvas notes

Modals · what's busy

1. Modal text is 0.8em on top of the 0.8 phone root ≈ 10px, and bodies are centred.

2. A floating box with a 1em margin: tall modals scroll inside it, and the buttons scroll away with them.

3. Two header styles (inverted strip, striped tool header) with a ~28px close.

4. Footer buttons are centred and ~28px tall; back and the main action differ only by frame weight.

5. Log actions: the danger zone stacks a 3px rule and an inverted heading inside an inverted-header modal.

6. Budget wizard: progress is faded text (0.45 opacity, under the contrast floor), and each saving choice is its own 2px box.

7. Category detail and import use native checkboxes; import's date order is a native select.

What changed

1. On phones every modal is a bottom sheet: full width, docked to the bottom, black header bar (the overlay rule) with a 44px close.

2. Bodies are left-aligned at 14px; sections are labels on a hairline rule.

3. The footer is pinned to the sheet: back (1px) on the left, the main action (2px) filling the rest, both 44px.

4. Danger keeps only the 3px rule and a ! heading, not a second black block. Destructive buttons get the 3px frame.

5. Wizard progress is numbered squares, current inverted; choices are 1px radio rows.

6. Ticks become [x] / [ ] text-mode boxes; on/off settings (fixed cost) use the switch.

Play: categories (tap a row, flip fixed cost) and the wizard (pick a choice).

Modals on wide screens

Centred 450px box in a 2px frame over the scrim, not a sheet. Same parts as phones: black header bar with a 44px ×, left-aligned body with section labels, footer with a 1px rule above.

The footer is right-aligned here (close · done), and buttons are 40px. Log actions, the budget wizard and import follow the same frame; the wizard keeps its numbered steps.

## Done when

- Matches the boards at 390px and, where there's a wide board, at 1440px (and 1024px for the financial log).
- Passes the per-screen checklist in `00-foundations.md`.
- Uses only design-system tokens; anything retired in `design-system/clean-up.md` that it touches is replaced.
- Visual test added or refreshed for the screen.
