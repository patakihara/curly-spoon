# morePanel

A control's More, in the back layer's panel: a bar with its close button (slot `close`, ✕) and the title (its param's label), over its content (the More's control rows). The button's action closes the More. While its rows scroll the bar stays at the top (`pinned`), on its own `fill`.

Its content slot (the More's rows, hire moreRow: no heading) follows the bar, rowGap apart; the bar is sticky while pinned.
