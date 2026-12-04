# Select

**(2026-11)** One of many options. Solid frame: **you choose**, not type.

- **Boxed:** a 44px `border-hairline` frame on `sheet`, with a 40px `▾` cell split off by the frame's line. Open / pressed: 2px frame, the `▾` cell inverted (`▴`). Empty: the prompt in `ink-muted`.
- **Inline:** in headers and rows (`JPY ▾`, `push only ▾`): bold text on a 1px solid underline, 44px hit area.
- **The open list (2026-12)** is drawn on every device, not the OS picker (it looked out of place on phones): it floats under the control like a Menu (`paper`, 2px frame, `shadow-float`), as wide as the frame, 44px options split by faint dashes (38px on wide), the chosen one inverted, disabled ones `ink-muted`. It scrolls inside the room on its side. The control is a select-only combobox (`SelectButton`): focus stays on it; arrows, Home/End, Enter/Space, Escape and type-ahead work as on a native select.
- **Listbox** for long or searchable lists (currency, place picker): a container with a `>` search line on top, 44px options split by faint dashes, the chosen one inverted. `CustomDropdown` becomes this.
