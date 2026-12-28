# frontLayer

The backdrop's content surface, one per backdrop page. Its top edge follows the back layer: expanded, partly collapsed (scrim) or fully collapsed (header only). Not interactive itself; its header and items are.

A surface (extends `surface`): tappable through the inherited `press` event.

Scrolling shows a thumb that fades out after a pause (motion `scrollThumb`, on the part `thumb`). A mouse on the strip at the end edge (scrollThumbHit) shows it, wider and stronger (the scrollThumbHover visuals); dragging it scrolls, a press beside it moves a page.
