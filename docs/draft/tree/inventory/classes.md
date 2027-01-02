# Every component drawing file, classed

71 files. **54 are data only**, 12 data plus a behaviour with a name, 3 need code of their own, 2 are basic pieces already.

## Data plus a named behaviour
- `App.dc.html`: what lies over what, and what is covered takes no input (a fact of the tree: order + covered); the inert repair (38-47) is a Chrome bug
- `AppBarPage.dc.html`: collapse-first scrolling, own scroll bar (platforms/web/scroll.js); groups loose buttons into a row itself (layerVals)
- `BackLayer.dc.html`: its panel is measured for core (report); hands scrolling on
- `Badge.dc.html`: short words where the long ones do not fit (fit)
- `BottomSheet.dc.html`: keeps the row in use in view, stops when scrolled by hand (keep)
- `FrontLayer.dc.html`: collapse-first scrolling, own scroll bar, jump to a letter (go)
- `ListRow.dc.html`: room for the buttons over its end (measureEnd; goes away if they are in the row), drag to reorder
- `MultiSelectChips.dc.html`: a picked chip is scrolled into view (keepShown)
- `SingleSelectChips.dc.html`: the same
- `SheetLayer.dc.html`: opens and closes as the mouse comes and leaves (app, not look)
- `Splash.dc.html`: starts in a first look and goes to its own (entering)
- `TabBar.dc.html`: the line lies under the picked tab, which is scrolled into view (moved)

## Code of their own
- `Header.dc.html`: the middle item centred between unequal sides, the find field taking the room, two buttons as a split pair (renderVals, 66 lines)
- `Menu.dc.html`: placed at the button that opened it, above or below, kept on screen (sync, renderVals)
- `Morph.dc.html`: a button that becomes a field: one box, two components, the keyboard handed over (moved, renderVals)

## Already a basic piece
- `ListItem.dc.html`: the press layer itself: hover, ripple, focus ring, keyboard (interactive.js)
- `Symbol.dc.html`: the icon itself

## Data only
AlphaIndex, BackdropPage, Button, Carousel, CheckRow, Checklist, Chip, CoverMarks, DateField, DetailHeader, Dialog, Drawer, DrawerItem, Dropdown, EmptyState, Fab, FeatureCard, FeatureList, FullscreenLayer, GridCard, GridLayout, GroupHeader, IconButton, Label, ListLayout, Logo, MenuItem, MorePanel, MultiSelectChip, NavBar, NavItem, NavRail, NowPlaying, PanelRow, PeekCard, ProgressBar, RangeField, Row, RowShelf, Scrim, ScrollerLayout, SearchField, SeekBar, ShelfHeading, SignInPage, Snackbar, StaleBanner, SuggestionList, SuggestionRow, Tab, Tile, TileGrid, Title, ToggleSwitch
