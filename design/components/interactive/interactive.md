# interactive

Abstract base of every interactive component: the six states, state layer, ripple, focus ring and disabled / busy opacity, plus the motions for every state transition (state layer, focus ring and disabled / busy opacity fade; pressing grows a disc, part `ripple`, from where it was pressed, which fades once released and grown). A control is busy at once, but only looks it when that lasts longer than `busyDelayMs`. Components extend it and store only what differs. Platforms draw it with one shared helper (web: `interactive.js`).

Cursor (`cursor`): the mouse pointer over it, per state; a hand while it can be activated, the arrow while disabled. Platforms read it instead of deciding it.

What scrolls under a still pointer is not hovered until the pointer moves on it.
