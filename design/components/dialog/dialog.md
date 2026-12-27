# dialog

Blocking overlay. Traps focus; back closes it before anything else. Use for a decision, with at most two actions.

A surface (extends `surface`): tappable through the inherited `press` event.

Its slots `confirm` and `cancel` are the overlay's own buttons (from config), each drawn by its hire; a button's action closes the dialog with its result. Tapping the scrim sends `close` with `cancel`.
