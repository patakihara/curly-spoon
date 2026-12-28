# header

A bar: start items, a title, end items (role `bar`, also `peek`). With an `expanded` slot the bar is taller at the top of the content and collapses as it scrolls (supplied `progress` 0 → 1); the expanded content fades and scales down and the title fades in.

A `middle` slot takes the room between the start and end items, up to middleMaxWidth, always in the middle of the bar: the search button, or Search's own field, a full pill. With nothing shown beside it, it takes the whole row, and its width moves there. The title is in the row, unless the middle is filled. With a `buttonFill` the icon buttons are filled circles, gap apart from the middle, and two at the end form a split pair (pairGap apart, inner corners pairRadius).

Dragging or wheeling on its expanded part (the detail) sends `scroll` with the new offset: the detail is a scroll surface, like the content below it.

Sizes Layout reads: `expandedHeight` (the bar with its detail; 0: no taller form, a hire with a detail sets it) and `maxWidth` (the peek card's widest; 0: none, the peek hire sets it).

What changes in it moves there (motion): items open and close in width and fade, its divider changes over. Under reduced motion only the fades play.
