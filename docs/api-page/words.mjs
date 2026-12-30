// The page's words: what each drawn object is, in plain words, and where it sits on the phone. Everything else on the page is
// read from the code (api/, app/, design/) by build.mjs.
//   where: [scene, x, y, w, h] on a 90 × 160 phone

export const GROUPS = [
  ['The backdrop page', 'The page the whole app is named after: a back layer you can reveal, and a front layer that slides over it.', ['backLayer', 'frontLayer', 'frontHeader', 'backdropPage']],
  ['Headers and what sits in them', 'One header shape serves the back layer, the app bar and the little player. It holds small items.', ['header', 'button', 'logo', 'text', 'switch', 'find', 'detail', 'seek']],
  ['Filters, tabs and search', 'All of these are one thing: a control for one of the page\'s params.', ['paramControl', 'paramControlRow', 'paramControlMore']],
  ['Lists and what is in them', 'The part of a page that comes from the backend.', ['content', 'item', 'contentState']],
  ['The app-bar page', 'A plainer page with a bar at the top, such as an album. Now playing is one with a sheet inside.', ['appBarPage', 'playerPage', 'pageSheet']],
  ['Layers', 'Things that open over the whole app. Each keeps its own stack of pages.', ['sheetLayer', 'drawerLayer', 'fullscreenLayer', 'overlay']],
  ['Around the app', 'What is there whichever page is open.', ['app', 'navigation', 'destination', 'splash']],
];

// the bases: never drawn, shown once as what their children share
export const SHARED = {
  page: { name: 'What every page shares', what: 'A title and params in its config, a state that keeps the params, and a state policy.' },
  layer: { name: 'What every layer shares', what: 'It is open or not, and draws the newest page of its stack.' },
};

export const OBJECTS = {
  app: { name: 'App', what: 'The root: it holds everything else on the screen.', where: ['deck', 0, 0, 90, 160] },
  backLayer: { name: 'Back layer', what: 'The coloured layer behind the page. Concealed, it shows its header and a row or two. Revealed, it also shows its panel, such as the genre filter in Library.', where: ['deck', 0, 0, 90, 70] },
  frontLayer: { name: 'Front layer', what: 'The white sheet with the page\'s content. It slides down to reveal the back layer.', where: ['deck', 0, 60, 90, 84] },
  frontHeader: { name: 'Front header', what: 'The strip at the top of the front layer: a title, a few items, and the arrow that reveals or conceals.', where: ['deck', 0, 60, 90, 18] },
  backdropPage: { name: 'Backdrop page', what: 'The page itself. It holds the two layers and hands both of them the page\'s params.', where: ['deck', 0, 0, 90, 144] },
  header: { name: 'Header', what: 'A row of items with a title. It can also hold one large detail, which shrinks as you scroll.', where: ['deck', 0, 6, 90, 20] },
  button: { name: 'Button', what: 'Anything you press that does one thing. It never knows whether it is a filled button, an icon or a menu row: the hire decides.', where: ['bar', 66, 52, 20, 20] },
  logo: { name: 'Logo', what: 'The app\'s mark. It moves with the music while something plays.', where: ['deck', 5, 9, 14, 14] },
  text: { name: 'Text', what: 'A line of words in a header or a body, such as the count of what is listed.', where: ['bar', 6, 82, 60, 10] },
  switch: { name: 'Switch', what: 'A button that steps a param to its next option, such as list or grid.', where: ['deck', 56, 63, 14, 12] },
  find: { name: 'Find', what: 'Search within what is on the page. It opens by itself when you scroll.', where: ['deck', 40, 63, 44, 12] },
  detail: { name: 'Detail', what: 'One thing shown large: the album you opened, the song that is playing, your account.', where: ['bar', 6, 22, 78, 52] },
  seek: { name: 'Seek bar', what: 'Where the song is, and a way to move it.', where: ['player', 8, 92, 74, 8] },
  paramControl: { name: 'Param control', what: 'One control for one param. Genre chips, the tabs, the sort dropdown and the search field all use it. Which one you see is the hire\'s choice.', where: ['open', 6, 48, 78, 12] },
  paramControlRow: { name: 'Param control row', what: 'One line of controls.', where: ['open', 4, 46, 82, 16] },
  paramControlMore: { name: 'More', what: 'What opens when a control has too many options to show: the panel turns into all of them.', where: ['open', 4, 28, 82, 74] },
  content: { name: 'Content', what: 'The list, grid or shelves of a page. It asks a data handshake for its items, using the page\'s params.', where: ['deck', 4, 80, 82, 62] },
  item: { name: 'Item', what: 'One row or card. The song is the data in it; the item is what you see and press.', where: ['deck', 6, 82, 78, 13] },
  contentState: { name: 'Content state', what: 'What a list shows when it has nothing: empty, an error, or offline.', where: ['deck', 20, 98, 50, 26] },
  appBarPage: { name: 'App-bar page', what: 'A page with a bar at the top. Below it: a list, fixed items, or both, such as an album\'s facts above its songs.', where: ['bar', 0, 0, 90, 144] },
  playerPage: { name: 'Player page', what: 'An app-bar page with a sheet inside it: Now playing, with Up next, Lyrics and Related.', where: ['player', 0, 0, 90, 160] },
  pageSheet: { name: 'Page sheet', what: 'The sheet inside the player page: its tabs and their list.', where: ['player', 0, 122, 90, 38] },
  sheetLayer: { name: 'Sheet layer', what: 'A layer that leaves a small piece of itself showing, the peek. Now playing is one.', where: ['deck', 0, 128, 90, 16] },
  drawerLayer: { name: 'Drawer layer', what: 'A layer that slides in from the side: the menu.', where: ['drawer', 0, 0, 62, 160] },
  fullscreenLayer: { name: 'Fullscreen layer', what: 'A layer that covers everything: Settings and Account.', where: ['bar', 0, 0, 90, 160] },
  overlay: { name: 'Overlay', what: 'Something short that sits on top of everything: a dialog, a menu, a message at the bottom.', where: ['dialog', 12, 52, 66, 50] },
  navigation: { name: 'Navigation', what: 'The bar at the bottom on a phone, the rail at the side on a wide screen.', where: ['deck', 0, 144, 90, 16] },
  destination: { name: 'Destination', what: 'One of the places in it: Browse, Library, Search.', where: ['deck', 32, 145, 26, 14] },
  splash: { name: 'Splash', what: 'What you see while the app starts.', where: ['splash', 0, 0, 90, 160] },
};

export const FILES = [
  ['api', 'The rules', 'What can exist and what shape it has. No app in it, no colours, no code that runs the app.', [['contracts.js', 'every schema'], ['api.d.ts', 'the same in TypeScript, with every other type'], ['invariants.js', 'checks any app must pass'], ['composition-rules.js', 'checks that the hires fit the app and the contracts'], ['gen-contracts.js', 'writes the schemas into api.d.ts']]],
  ['app', 'This app', 'Which pages there are, what is on them, and which component draws each thing.', [['app-config.json', 'the app-config: pages, items, the buttons and state policies that are the same everywhere, data types, data handshakes'], ['hires/', 'one folder per hire: a component, and the contract it fills'], ['composition.json', 'which hire goes where'], ['texts/', 'every word, per language'], ['load-app.js', 'loads all of these'], ['fake-backend.js', 'the made-up backend, with catalog.js, auralis/ and art/ behind it']]],
  ['core', 'The engine', 'Reads the app-config, keeps the state, answers intents, fills the contracts. It never draws.', [['navigation.js', 'the state, and what changes it'], ['contracts.js', 'fills every contract'], ['layout.js', 'works out sizes and places'], ['player.js', 'the queue, speed and sleep timer'], ['compose.js', 'finds the hire that draws a thing'], ['interaction.js', 'hover, press, focus and busy'], ['config.js', 'puts back what app-config.json says only once, such as the buttons that are the same everywhere']]],
  ['design', 'The look and the motion', 'The components, as data. It knows nothing of this app.', [['design.json', 'what there is to load: the name of every component, where the tokens and the animations are, and which sizes grow with larger text'], ['tokens.json', 'colours, sizes, times'], ['components/', 'one folder per component'], ['choreography.json', 'which change plays which animation'], ['texts/', 'the words components bring themselves, per language'], ['assets/', 'the fonts and the logo'], ['load.js', 'loads all of these'], ['build.js', 'writes the tokens for each platform, and the types; write-generated.mjs runs it'], ['checks.js', 'checks that no colour or size is written by hand'], ['overrides.js', 'saves the edits you make in the mockup artifact']]],
  ['platforms', 'What makes it run somewhere', 'Only the web so far.', [['web/', 'draws the components in a browser, and plays the animations'], ['web.json', 'which components the web has'], ['lint-web.js', 'checks that the web code holds no colour or size of its own']]],
];

export const ACTIONS = [
  ['NavAction', 'change something in the app: open a page, switch tabs, show a menu'],
  ['PlayerAction', 'ask the player: play, skip, add to the queue'],
  ['ShellAction', 'ask the phone or browser: copy a link'],
  ['DataAction', 'ask the backend: request an album, reorder a playlist'],
  ['MessageAction', 'say something at the bottom of the screen for a moment'],
];

export const PLAYER_INTENTS = [
  [['playQueue'], 'play these tracks, from this one and this moment'],
  [['enqueue'], 'add tracks at the end, or right after the current one'],
  [['play', 'pause', 'toggle'], 'start and stop'],
  [['next', 'previous'], 'the track after or before'],
  [['playIndex'], 'jump to a track in the queue'],
  [['move'], 'drag a track to another place'],
  [['moveNext'], 'make a track in the queue the next one'],
  [['remove', 'clearNext'], 'take out one track, or all that is to come'],
  [['undoRemove'], 'put back what was just taken out'],
  [['seek', 'seekBy'], 'go to a moment, or some seconds back or forward'],
  [['setSpeed'], 'how fast books and podcasts play'],
  [['setSleep'], 'stop after a while, or when the track ends'],
  [['setRepeat', 'cycleRepeat'], 'repeat nothing, everything or one track'],
  [['setShuffle', 'toggleShuffle'], 'play in a mixed order'],
];
