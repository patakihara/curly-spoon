# nowPlaying

What is playing, as one 48px row: art, title over subtitle (mono), transport controls. The same component is the compact peek, the wide floating card and the bar above an expanded Up next sheet — they look identical.

A surface (extends `surface`): tappable through the inherited `press` event.

While nothing plays there is no art and its place is closed up, so the text starts where the art would; its motions
open the place when something starts.

Parts motion names: art (hidden while nothing plays) · artGap (the space after it) · title · subtitle · controls · cover (the surface's colour over the
text from the controls' start on, under the controls; hidden at rest).
