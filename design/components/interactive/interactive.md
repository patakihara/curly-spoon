# interactive

Abstract base of every interactive component: the six states, state layer, ripple, focus ring and disabled / busy opacity, plus the motions for every state transition (state layer, focus ring and disabled / busy opacity fade, a slight press scale; pressing grows a disc, part `ripple`, from where it was pressed, which fades once released and grown). Components extend it and store only what differs. Platforms draw it with one shared helper (web: `interactive.js`). Large surfaces (listItem and its children: rows, cards, header overlays) keep scale 1 when pressed, so the ink fills them edge to edge.

Cursor (`cursor`): the mouse pointer over it, per state; a hand while it can be activated, the arrow while disabled. Platforms read it instead of deciding it.

What scrolls under a still pointer is not hovered until the pointer moves on it.
