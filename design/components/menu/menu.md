# menu

Overlay menu (OverlayConfig kind menu): a short list of actions — each item { label, icon, action }; picking one runs it and closes the menu. Back or a tap outside closes it.

A popup beside the control that opened it, at every size. What a ⋮ button opens is `menuSheet`, a bottom sheet on a phone.

`sentBy`: the control that opened it (the engine's overlay value; none when nothing drawn sent it). The popup form hangs below that control, its end edge aligned to the control's end edge (start to start for a control in the frame's start half), `popupGap` under it and at least `popupMinEdge` from the frame's end; the sheet form ignores it.

A surface (extends `surface`): tappable through the inherited `press` event.
