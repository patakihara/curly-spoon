# D: slots or children? (main session, 2 Jan 04:15)
ANSWER: yes, a real difference, and our contracts call the one by the other's name.
- CHILDREN = what belongs to a thing: things, in named groups, no position (header: items, detail; overlay: confirm, items). Contract side.
- SLOT = a place in a component where a component is put (appBar: start, title, end, expanded, bottom). Component side.
- Our header is the proof: contract {items, detail}; appBar/backHeader/peekHeader each have different slots for the same children. Putting
  children into slots = arranging = the composition/tree. Where names coincide (dialog confirm/cancel, menu items, backLayer.*) it looks the same.
- In Flutter a slot is only a constructor argument whose type is Widget (child, children, leading, title, actions): so a slot is a prop.
  Our component JSON already does this (props: type 'slot'). Compose calls the same "slots": TopAppBar(title, navigationIcon, actions).
- So: contract gives `children` (or simply: fields whose value is another thing); component has slots (= props that take a component).
- 56 contract slots; 13 are always-there buttons (disclosure, retry, openFind, closeFind, close, apply, cancel...) -> not children of the config.
Precedent: Flutter's own package rfw (Remote Flutter Widgets): trees of widgets as data, compiled-in "local widget library" at the bottom;
  its README says not for page transitions, drag and drop, custom painters -> exactly where own code remains.
  https://pub.dev/packages/rfw · https://developer.android.com/develop/ui/compose/layouts/basics · https://api.flutter.dev/flutter/widgets/SlottedMultiChildRenderObjectWidget-class.html

API SHAPE (to write and type-check once A, B, C are back): schema = { config, data?, state?, statePolicy?, computed?, contract { props, children, intents } }.
 props/children stay paths (From<'state.expanded'>), as she liked. `slots` -> `children`; always-there buttons leave it, the component draws them and
 sends an intent. `needs`/`gives` go: a path may start at the nearest thing of a kind around it (From<'page.params'>, From<'backLayer.state.expanded'>),
 as Flutter's InheritedWidget. children's type = its config's type (Thing[]), no lists of allowed kinds. Component: props, of which some take a component (slots).
