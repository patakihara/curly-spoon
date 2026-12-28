# appBarPage

An app-bar page (role `appBarPage`): the app bar (`appBar`) over scrolling content or a fixed body. Parts come from the page config (`header`, `content` | `body`); a body without an inner sheet is a centred column (bodyPadding, bodyGap). Its look is the app bar's (page / layer form). A page with an inner sheet is a `playerPage`, which extends this.

Scrolling shows a thumb that fades out after a pause (motion `scrollThumb`, on the part `thumb`). The thumb shows the page's whole offset, the bar's collapse included. A mouse on the strip at the end edge (scrollThumbHit) shows it, wider and stronger (the scrollThumbHover visuals); dragging it scrolls, a press beside it moves a page.
