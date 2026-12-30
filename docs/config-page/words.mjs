// The page's words. Everything else on it is read from the files by facts.mjs, which stops when something there has no words here.

// ── app/app-config.json: its top-level parts, in groups
export const KEYS = [
  ['The places', 'where you can be', {
    decks: 'the main pages, each with a button in the bar',
    startDeck: 'the one the app opens on',
    pages: 'the pages an item opens, such as an album: written once, filled by whichever item was tapped',
    layers: 'what opens over the app: Now playing, the menu, Settings, the account',
    navigation: 'the bar and the rail: the buttons beside the decks, and when the labels hide' }],
  ['The data', 'what the app knows of its content', {
    dataTypes: 'the kinds of thing there are, and their fields',
    dataHandshakes: 'where each list comes from, what it takes and what it gives' }],
  ['Shared by all of it', 'written once, used everywhere', {
    buttons: 'buttons that are the same everywhere, such as each row’s menu and Retry',
    statePolicies: 'how a page’s state behaves, where the page says nothing of its own',
    messages: 'how long a message at the bottom stays',
    prefs: 'the settings: their type, choices and default',
    texts: 'every word, per language: kept in app/texts, put in here when the app loads',
    locales: 'the languages, and which way each is read' }],
  ['Around it', 'how you get in, and get back', {
    launch: 'how long the logo stays at the start',
    session: 'the pages you must pass first: signing in, the welcome',
    routes: 'the web address of each place',
    persist: 'what is remembered after a restart',
    shortcuts: 'keys on a keyboard',
    breakpoints: 'the width from which it is laid out as a wide screen',
    contractVersion: 'the version of the API it is written for' }],
];

// ── what a param can say of itself
export const PARAM_TYPES = {
  choice: 'one of a list', choices: 'several of a list', text: 'words you type', flag: 'on or off', number: 'a number, or from one to another', date: 'a day, or from one to another',
};
export const PARAM_FIELDS = {
  options: 'what there is to choose from, written here or asked of the backend',
  motion: 'the animation its change plays: slide, swap, or none',
  axis: 'its options lie side by side, so a change has a direction to slide in',
  url: 'its value is in the web address',
  filter: 'it narrows the list, and counts in “2 filters”',
  apply: 'with onApply, a change waits until you confirm it',
  data: 'with false, its change does not load the list again',
  range: 'it holds two values, from and to',
  defaultPref: 'until you choose, a setting decides',
  history: 'with pushFirst, Back returns it to its default first',
};

// ── a value may be a rule
export const VALUES = [
  ['text', 'words, by their name in app/texts, in the language in use'],
  ['bind', 'a value read from somewhere else'],
  ['derived', 'something core works out, such as how many are listed'],
  ['if', 'one thing while something holds, another while it doesn’t'],
];
// where a path starts → what it reads
export const ROOTS = {
  'params.': 'the page’s params', 'pending.': 'a param’s value that is not applied yet', 'back.': 'the back layer’s state',
  '$item': 'the row or card', '$opener': 'the item that opened this page', '$player': 'the player', '$prefs': 'the settings',
  '$content': 'the list on the page', '$navigation': 'the bar or the rail',
};

// ── state policies: what is kept, what a reaction waits for
export const FIELDS = {
  'back.expanded': 'back layer revealed', 'back.headerHidden': 'its header hidden', 'back.openMore': 'which “More” is open', 'back.scroll': 'where its panel is scrolled to',
  'front.scroll': 'where the list is scrolled to', 'front.find.opened': 'search in the list opened', 'front.find.closed': 'search in the list closed',
  scroll: 'where it is scrolled to', 'find.opened': 'search in the list opened', 'find.closed': 'search in the list closed',
  'sheet.expanded': 'its sheet up', stack: 'the pages opened on it', open: 'open', expanded: 'the rail showing its labels', labelsHidden: 'the bar’s labels hidden',
};
export const EVENTS = {
  applyParams: 'you confirm what you typed', back: 'you go back', conceal: 'the back layer is concealed', deckSwitch: 'you go to another deck',
  editParam: 'the text cursor comes in or leaves', focus: 'you go to a deck', layerOpen: 'it opens', open: 'a page opens', openLayer: 'another layer opens',
  paramChange: 'a param changes', paramPending: 'something is typed', paramReselect: 'the chosen one is tapped again', reselect: 'the deck’s own button is tapped again',
  reselectDeck: 'a deck’s own button is tapped again', return: 'you come back to the page', scroll: 'it is scrolled', scrollDown: 'the list is scrolled down', scrollUp: 'the list is scrolled up',
  scrollTop: 'the list is back at the top', setParams: 'a param is set', toggleExpanded: 'it is tapped open or closed', toggleNavigation: 'the rail’s menu button is tapped', toggleParam: 'a filter is tapped',
};

// ── the animations: every rule of design/choreography.json, by what it waits for (facts.mjs ruleKey)
export const RULE_GROUPS = [
  ['pages', 'Pages open from what you tapped', {
    'deck.stack page=backdrop grew=true': ['Opening an artist or a shelf', 'The picture you tapped flies to its place on the new page, the front layer slides to its new height, and the rest fades through.'],
    'deck.stack page=backdrop grew=false': ['Going back from an artist or a shelf', 'The same, the other way: the picture flies back to the item it came from.'],
    'layer.stack page=backdrop grew=true': ['Opening an artist or a shelf in a layer', 'As on a deck.'],
    'layer.stack page=backdrop grew=false': ['Going back from one inside a layer', 'As on a deck.'],
    'deck.stack page=appBar grew=true': ['Opening an album, a book or an episode', 'The page grows out of the front layer, from its shape to the whole screen, and the picture flies to its place.'],
    'deck.stack page=appBar grew=false': ['Going back from an album, a book or an episode', 'The page shrinks back into the front layer.'],
    'app.activeDeck page=appBar': ['Switching deck with an album open', 'The page shrinks into the front layer.'],
    'app.activeDeck': ['Switching deck', 'The old list fades out, the new one fades in, and the front layer slides to its height there.'] }],
  ['back', 'The front layer slides to reveal the back layer', {
    'backLayer.expanded to=true': ['Revealing the back layer', 'The front layer slides down. In Library the tab’s name travels up into the title, along an L.'],
    'backLayer.expanded to=false': ['Concealing the back layer', 'The front layer slides up, and the name travels back.'],
    'backLayer.openMore': ['Opening or closing a More', 'The panel changes, and the front layer follows its height.'],
    'backLayer.headerHidden': ['The back layer’s header hiding on scroll', 'Everything moves up by the header’s height, quickly.'] }],
  ['params', 'Tabs slide, filters fade', {
    'page.params id=player motion=slide direction=0': ['A tab in Now playing, with nowhere to slide', 'Nothing moves.'],
    'page.params id=player motion=slide': ['A tab in Now playing', 'The list in its sheet slides out one side while the new one comes in from the other.'],
    'page.params id=player': ['Any other change in Now playing', 'Nothing moves.'],
    'page.params motion=slide reveals=true': ['A tab that also reveals the back layer', 'The list slides while the front layer goes down and the tab’s name travels up.'],
    'page.params motion=slide direction=0': ['A tab, with nowhere to slide', 'Only the layers move, if their height changes.'],
    'page.params motion=slide': ['A tab', 'The list slides out one side while the new one comes in from the other.'],
    'page.params motion=swap': ['A filter, a sort, a layout', 'The list fades out, and the new one fades in where it was.'],
    'page.params': ['Any other param', 'Only the layers move, if their height changes.'] }],
  ['layers', 'Layers grow or slide in over the app', {
    'layer.open id=nowPlaying to=true': ['Opening the player', 'The small player grows into the page. Its cover flies to the large one, its buttons fade first, its corners straighten as it arrives, and its colour goes last.'],
    'layer.open id=nowPlaying to=false': ['Closing the player', 'The page shrinks into the small player, and the cover flies back.'],
    'pageSheet.expanded': ['The Up next sheet, up or down', 'The sheet slides over the player, and what it covers fades.'],
    'layer.open id=Dedede to=true': ['Opening Settings', 'A circle grows from the button you pressed until it covers the page.'],
    'layer.open id=Dedede to=false': ['Closing Settings', 'The circle shrinks back to where it started.'],
    'layer.open': ['Opening or closing the menu or the account', 'The menu slides in from the side, the account page from below, and the bar moves out of the way.'],
    'app.overlays grew=true': ['A dialog, menu or message opening', 'It fades in.'],
    'app.overlays grew=false': ['A dialog, menu or message closing', 'It fades out.'] }],
  ['queue', 'What you play is thrown into the small player', {
    'player.queue position=now': ['Play now', 'The cover moves to right above its place and falls onto the old one. The small player looks as it did until then.'],
    'player.queue position=next': ['Play next', 'It lands beside the playing cover and slides under it, while the words move aside and back.'],
    'player.queue position=last': ['Add to queue', 'The buttons move aside, the cover lands where they were, and they slide back over it.'] }],
  ['around', 'The bar, the start and signing in have their own', {
    'navigation.labelsHidden': ['The bar’s labels hiding on scroll', 'The labels fade and the icons move closer together.'],
    'navigation.expanded': ['The rail showing its labels', 'It widens, and all beside it gives way.'],
    'app.launch': ['The app starting', 'The logo’s screen fades, then the back layer, the front layer, the bar and the small player rise in turn.'],
    'app.session to.signedIn=true': ['Signing in', 'As at the start.'],
    'app.session to.signedIn=false': ['Signing out', 'The sign-in page fades in over the app.'] }],
];

export const BLOCKS = {
  tween: ['Tween', 'A value goes from one to another: a height, a colour, a fade.'],
  travel: ['Travel', 'A piece moves to another place.'],
  swap: ['Swap', 'One thing goes, another comes.'],
  reveal: ['Reveal', 'A shape opens over something.'],
  keep: ['Keep', 'A thing looks as it did until another step gets somewhere.'],
};
export const SEQUENCES = {
  throwIntoPeek: 'the cover’s way into the small player', frame: 'the front layer, the header and the small player going to their new places', backFrame: 'the same, with the back layer’s rows',
  backShows: 'the back layer’s parts showing and hiding', pageCollapses: 'an opened page shrinking into the front layer', playerMoves: 'what opening and closing the player have in common', rowDrag: 'a row you drag: it lifts, and the others make room',
};

// what a tween changes, in words
export const PROPS = {
  opacity: 'fade', translateX: 'move sideways', translateY: 'move up or down', scale: 'grow or shrink', rotate: 'turn', width: 'change width', height: 'change height', maxWidth: 'change width', top: 'slide up or down', left: 'slide sideways',
  radius: 'change corners', color: 'change colour', background: 'change colour', shadow: 'change shadow', visibility: 'show or hide', outlineColor: 'change outline', borderColor: 'change outline', fontSize: 'change size', size: 'change size', scroll: 'scroll', clip: 'are cut',
};
// pieces, as the timelines name them
export const PIECES = {
  'source.image': 'picture you tapped', source: 'what you tapped', 'target.image': 'its picture', backdropPage: 'page', 'backdropPage.surface': 'page behind', drop: 'flying cover',
  frontLayer: 'front layer', 'frontLayer.content': 'list', 'frontLayer.body': 'list', 'frontLayer.index': 'letter index', 'frontLayer.scrim': 'front layer’s dimming',
  backLayer: 'back layer', 'backLayer.header': 'top row', 'backLayer.controls': 'tabs and filters', 'backLayer.panel': 'panel', 'backLayer.actions': 'its buttons',
  'backLayer.header.title': 'title', 'backLayer.header.title.text': 'title’s words', 'backLayer.controls.selected': 'chosen tab’s name', 'backLayer.controls.selected@after': 'chosen tab’s name',
  'backLayer.header.start': 'first button', 'backLayer.header.middle': 'search bar', 'backLayer.header.end': 'last button', 'backLayer.header.expanded': 'large details', 'backLayer.header.wash': 'glow',
  appBarPage: 'opened page', 'appBarPage.fill': 'opened page', 'appBarPage.frame': 'opened page', 'appBarPage.header.sheet': 'its sheet', 'appBarPage.header.row': 'its top row', 'appBarPage.rows': 'its rows', 'appBarPage.header.title': 'its title',
  playerPage: 'player', 'playerPage.sheet': 'Up next sheet', 'playerPage.sheet.content': 'list in the sheet', 'playerPage.sheet.groupHeader': 'sheet’s headings', 'playerPage.header': 'top row', 'playerPage.body': 'cover and controls', 'playerPage.row': 'small row above the sheet',
  'playerPage.row.art': 'large cover', 'playerPage.body.detailHeader.image': 'large cover', 'sheetLayer.peek': 'small player’s row', 'sheetLayer.peek.nowPlaying.art': 'cover', 'sheetLayer.page': 'player page', 'sheetLayer.scrim': 'dimming',
  bottomSheet: 'sheet', sideSheet: 'sheet at the side', peekCard: 'floating small player', nowPlaying: 'small player', 'nowPlaying.art': 'playing cover', 'nowPlaying.title': 'title', 'nowPlaying.subtitle': 'second line', 'nowPlaying.controls[]': 'buttons', 'nowPlaying.cover': 'cover over the words',
  navBar: 'bar', 'navBar.label': 'labels', 'navBar.group': 'icons', navRail: 'rail', 'drawer.panel': 'menu', 'drawer.scrim': 'dimming', fullscreenLayer: 'layer’s page', dialog: 'dialog', menu: 'menu', snackbar: 'message',
  splash: 'start screen', 'splash.fill': 'start screen', 'splash.logo': 'logo', signInPage: 'sign-in page', 'signInPage.fill': 'sign-in page', 'signInPage.text': 'its words', 'signInPage.logo': 'logo', app: 'app', 'app@before': 'app as it was',
};

// ── the components' own motions: the name in the component's file → what it is
export const MOTIONS = {
  itemWidth: 'items make room when one comes or goes', itemOpacity: 'an item coming or going fades', scrollThumb: 'the scroll thumb shows and fades', selection: 'the colour when picked', placeholder: 'the pulse while loading', width: 'widening with the rail',
  icon: 'one icon turning into another', rotation: 'the arrow turning', stateLayer: 'the shadow when pressed', press: 'the ripple', focusRing: 'the keyboard’s outline', contentOpacity: 'fading when unavailable', levels: 'the bars moving with the music',
  scrollThumbShow: 'the scroll thumb showing', scrollThumbHover: 'the scroll thumb widening under the pointer', divider: 'the line under it showing', rowHeight: 'the row changing height', buttonsMakeRoom: 'the buttons making room', fill: 'the icon filling when picked', titleOpacity: 'the title fading',
  morphed: 'changing shape', check: 'the checkmark coming and going', place: 'the cover making room', logoOpacity: 'the logo fading in', logoScale: 'the logo growing', indicator: 'the line gliding to the chosen tab', thumb: 'the knob going over',
};

// ── where to change what: [what you want, the file, where in it]
export const CHANGES = [
  ['What is on a page, and in what order', 'app/app-config.json', 'the page, under decks, pages or layers'],
  ['What a tap does', 'app/app-config.json', 'the button’s action'],
  ['When something opens, hides or resets', 'app/app-config.json', 'the page’s statePolicy'],
  ['A word', 'app/texts/', 'one file per language'],
  ['Which component draws something', 'app/composition.json', 'its placement'],
  ['A size or a colour', 'design/components/', 'the component’s visuals, or the token it names'],
  ['How long all medium moves take', 'design/tokens.json', 'motion.duration.medium'],
  ['One animation of the app', 'design/choreography.json', 'its rule'],
  ['A ripple, a glide, a pulse', 'design/components/', 'the component’s motion'],
];

// ── the pages an item opens, by their name in app-config.json, and the kinds of layer
export const OPENED = { shelfPage: 'a whole shelf', person: 'an artist or author', collection: 'an album, book or show', episode: 'an episode' };
export const LAYER_KINDS = { sheet: 'a sheet from below', drawer: 'slides in from the side', fullscreen: 'covers everything' };
