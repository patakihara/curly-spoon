# frontLayer

The backdrop's content surface, one per backdrop page. Its top edge follows the back layer: expanded, partly collapsed (scrim) or fully collapsed (header only: what is under it fades out, `bodyOpacity`). Not interactive itself; its header and items are. Collapsed, it only answers a tap, anywhere on it, which expands it again.

A surface (extends `surface`): tappable through the inherited `press` event.

Scrolling shows a thumb that fades out after a pause (motion `scrollThumb`, on the part `thumb`). The thumb shows the page's whole offset, the bar's collapse included. A mouse on the strip at the end edge (scrollThumbHit; inside of the alphabetical index where one shows) shows it, wider and stronger (the scrollThumbHover visuals); dragging it scrolls, a press beside it moves a page.
