// The API page's section on the app-config: what can be written in app/app-config.json, in plain words. The examples are read from
// the app-config itself, and the types from api/api.d.ts, by build.mjs, which passes in what is needed to write them.

// what stands at the top of the file
const KEYS = {
  contractVersion: 'the version of this API it was written for',
  decks: 'the main places of the app: Browse, Library, Search. Each starts at one page',
  layers: 'what opens over the whole app: Now playing, the menu, Settings, Account',
  pages: 'the pages that are opened from something in a list, such as an album. Each is written once and used for every album',
  startDeck: 'the deck the app starts on',
  navigation: 'the buttons beside the decks, and how the bar and the rail behave',
  buttons: 'the buttons that are the same everywhere, each written once',
  statePolicies: 'the state policies most pages share',
  prefs: 'the settings a person can change',
  dataTypes: 'the kinds of things the backend has: song, person, album',
  dataHandshakes: 'where the backend has them, and what to ask',
  session: 'the pages that come first: signing in, getting started',
  routes: 'the address of each deck and layer in the browser',
  shortcuts: 'keys on a keyboard',
  persist: 'what is kept when the app is closed',
  messages: 'how long a short message stays',
  locales: 'the languages, and which way each is read',
  launch: 'how long the splash stays, at the least',
  breakpoints: 'when a screen counts as wide',
  texts: 'every word, per language. It has files of its own, in app/texts/',
};

const PATHS = [
  ['params.tab', 'a param of the page: which tab is chosen'],
  ['pending.q', 'the same, but with what is typed and not applied yet'],
  ['back.expanded', 'a state field of the page: whether its back layer is revealed'],
  ['$item.title', 'the item it is about, such as the row whose menu is open'],
  ['$opener.id', 'the item that opened this page, such as the album'],
  ['$player.current.title', 'the player: the song that is playing'],
  ['$prefs.skipSeconds', 'a setting'],
  ['$content.empty', 'the page\u2019s list: whether it has nothing in it'],
  ['$marks.subscribed', 'a set of items the person keeps'],
  ['$navigation.expanded', 'the rail: whether it shows its labels'],
  ['$value', 'the value just chosen in a control'],
  ['$here.page', 'where a shared button sits: its page, its param'],
];

const DERIVED = {
  deckName: 'the name of the open deck',
  pageTitle: 'the title of the page',
  contentSummary: 'how many items are listed, in words',
  total: 'how many items are listed, as a number',
  count: 'how long a list is',
  summary: 'the chosen option of a param, in words: \u201cMusic\u201d',
  changed: 'whether a param differs from its default',
  filters: 'how many filters are on',
  scrolled: 'whether the page is scrolled down',
};

const CONDITIONS = [
  ["{ path: 'params.tab', equals: 'requests' }", 'what is at a path is this value'],
  ["{ path: '$marks.subscribed', includes: { bind: '$item.id' } }", 'the list at a path has this in it'],
  ["{ derived: 'changed', of: 'params.genre', equals: true }", 'something core works out is this'],
  ["{ env: 'layout', equals: 'wide' }", 'the device or the screen is like this'],
  ["{ player: 'status', equals: 'idle' }", 'the player is like this'],
  ["{ player: 'queue', of: '$opener.tracks', equals: 'contains' }", 'the queue has all of these songs (contains), lacks some (absent) or is empty (empty)'],
  ["{ layer: 'nowPlaying', open: true }", 'a layer is open, or not'],
  ['{ not: … }', 'the condition in it does not hold'],
  ['{ all: [ … ] }', 'every condition in it holds'],
  ['{ any: [ … ] }', 'at least one of them holds'],
];

const PARAM_TYPES = [
  ['choice', 'one of its options: a tab, the sort order'],
  ['choices', 'any number of its options: genres'],
  ['text', 'words you type: a search'],
  ['flag', 'on or off: only what is downloaded'],
  ['number', 'a number, or from one to another: years'],
  ['date', 'a day, or from one to another'],
];

const EVENTS = {
  deckSwitch: 'another deck was opened',
  layerOpen: 'a layer was opened',
  baseSwitch: 'another deck or a layer was opened',
  reselect: 'the open deck was pressed again, at its first page',
  return: 'you came back to the page',
  scrollTop: 'the list is back at its top',
  scrollDown: 'the list was scrolled down',
  scrollUp: 'the list was scrolled up',
  conceal: 'the back layer was covered again',
  paramChange: 'a param changed. With a name: only that one',
  paramReselect: 'the option already chosen was pressed again',
  paramPending: 'something was typed or picked that waits to be applied',
};

const INTENTS = {
  open: 'open an item\u2019s page',
  openLayerPage: 'open a page inside a layer, such as Playback in Settings',
  back: 'go back, as the phone\u2019s own back does',
  up: 'the back arrow in the app: leave this page for the one under it',
  switchDeck: 'go to another deck',
  reselectDeck: 'the deck you are on was pressed again',
  setParams: 'give params a value',
  toggleParam: 'add or take away one option of a param',
  resetParams: 'put params back to their default',
  applyParams: 'apply the values that wait',
  discardParams: 'drop the values that wait',
  editParam: 'the text cursor came into a field, or left it',
  setExpanded: 'reveal or cover the back layer, or open or close a page\u2019s sheet',
  toggleExpanded: 'the same, but the opposite of how it is now',
  scroll: 'something was scrolled to here',
  toggleNavigation: 'show or hide the rail\u2019s labels',
  openLayer: 'open a layer',
  closeLayer: 'close a layer',
  focus: 'this deck or layer is the one in use now',
  setDevice: 'the screen changed: its size, or touch',
  setPrefs: 'change settings',
  openOverlay: 'show a dialog, a menu or a message',
  closeOverlay: 'close a dialog, a menu or a message',
  retry: 'load a list again',
  session: 'signed in, signed out, or done with getting started',
  navigateUrl: 'go to an address',
  restore: 'put back what was kept when the app was closed',
  launched: 'the app has started: the splash can go',
  openFind: 'open the search within a page',
  closeFind: 'close the search within a page',
  openMore: 'show all options of a control',
  closeMore: 'close the list of all options',
  toggleMark: 'add an item to a set the person keeps, or take it out',
  setFollow: 'let the lyrics follow the song again, or stop',
};

const FIELD_KINDS = [
  ['text', 'words'], ['number', 'a number'], ['flag', 'yes or no'], ['image', 'a picture'],
  ['link', 'what it opens: a page'], ['track', 'something the player can play'], ['tracks', 'several of those'],
  ['items', 'other items inside it: what is on a shelf'],
];

// h: { app, code, json, types, esc, link, silent }  types(names): a fold with those types · silent(what, names): says on the console which names have no words
export function configSection({ app, code, json, types, esc, link, members, namesOf, silent }) {
  const js = v => code(json(v), 'js'), c = s => `<code>${esc(s)}</code>`;
  const rows = (list, cls = 'asks two') => `<ul class="${cls}">${list.map(([a, b]) => `<li>${c(a)}<span>${b}</span></li>`).join('')}</ul>`;
  const worded = (what, names, words) => { silent(what, names.filter(n => !words[n])); return rows(names.map(n => [n, esc(words[n] || '')])); };
  const lib = app.decks.find(d => d.id === 'library').page, P = lib.params, header = lib.back.header.items;
  const search = app.decks.find(d => d.id === 'search').page, np = app.layers.find(l => l.id === 'nowPlaying'), account = app.layers.find(l => l.id === 'account');
  const sortRow = lib.back.panel.find(r => r.controls.some(x => x.bind === 'sort'));
  const yearRow = lib.back.panel.find(r => r.controls.some(x => x.bind === 'genre'));
  const libButton = header.find(i => i.kind === 'button');
  const same = ks => ks.map(k => `<a href="#${k}">${c(k)}</a>`).join(', '), are = ks => ks.map(([k, id]) => `${c(k)}: ${link(id)}`).join(', ');
  const kinds = [
    ['items', 'each is the object of that name: ' + same(['button', 'text', 'logo', 'switch', 'find', 'detail', 'seek', 'paramControl'])],
    ['pages', are([['backdrop', 'backdropPage'], ['appBar', 'appBarPage']])],
    ['layers', are([['sheet', 'sheetLayer'], ['drawer', 'drawerLayer'], ['fullscreen', 'fullscreenLayer']])],
    ['overlays', `${c('dialog')}, ${c('menu')} and ${c('snackbar')} are all an ${link('overlay')}; a snackbar is a short message at the bottom`],
  ];

  return `<section id="config"><h2>The app-config</h2><p>One file, <code>app/app-config.json</code>, says what is in this app. This is everything that can be written in it. The examples are Library\u2019s where it has one.</p>
<h3>What is in it</h3>${worded('app-config', members('AppConfig').map(m => m.name), KEYS)}
${types('The type of the whole file', ['AppConfig'])}

<h3 id="kind">What a thing is: kind</h3><p>Each item, page, layer and overlay says which of <a href="#objects">the objects</a> it is, in its <code>kind</code>. That decides what else can be written in it, and which contract it gets. Library\u2019s search bar is a button:</p>
${js(libButton)}
<ul class="asks two">${kinds.map(([where, w]) => `<li>${where}<span>${w}</span></li>`).join('')}</ul>
<p>An <code>appBar</code> page that has a sheet inside is a ${link('playerPage')}.</p>
<p><code>shared</code> is no object. <code>{ kind: 'shared', name: 'menu' }</code> stands for the button called <code>menu</code> under <code>buttons</code>. What is written beside it replaces what that button says itself.</p>
<p>An item\u2019s <code>name</code> tells it apart from the others in its list. Composition may use it to choose a hire for just that one.</p>
${types('The types', ['HeaderItemConfig', 'BodyItemConfig', 'SharedButtonConfig', 'ParamItemConfig', 'DetailItemConfig', 'AppButtons', 'OverlayKind', 'OverlayHistory', 'DialogTexts', 'SnackbarTexts'])}

<h3 id="values">A value that can change: bind, text, derived, if</h3><p>Most values can be written plainly, or as a rule that core answers again and again. There are four rules.</p>
<p><b>text</b> names words from <code>app/texts/</code>, so that they can be in any language. <code>args</code> are what is filled into them. This is the title of Library\u2019s front layer, \u201cYour albums (24)\u201d for example:</p>
${js(lib.front.header.title)}
<p><b>bind</b> takes the value from somewhere, such as <code>{ bind: 'params.tab' }</code>: whichever tab is chosen. The words after it are a path:</p>
${rows(PATHS.map(([a, b]) => [a, esc(b)]))}
<p><b>derived</b> is something core works out. <code>of</code> says of what, where it needs to know:</p>
${worded('derived', Object.keys(DERIVED), DERIVED)}
<p><b>if</b> chooses between two values by a condition. This is what the filter for the year is called:</p>
${js(P.year.label)}
${types('The types', ['PropValue', 'Bind', 'TextRef', 'Derived', 'IfValue', 'IfActions', 'Title', 'TitleFromItem'])}

<h3 id="when">When something shows: conditions</h3><p>A condition is a test on something in the app. <code>when</code> says that a thing shows only while its condition holds. This is Library\u2019s \u201cSort by\u201d, which shows unless the tab is Requests:</p>
${js(sortRow)}
<p>And its genres, which need three things at once:</p>${js(yearRow)}
<p>These are the tests there are:</p>
${rows(CONDITIONS.map(([a, b]) => [a, esc(b)]))}
<p>An item whose <code>when</code> doesn\u2019t hold is hidden but still there, so it can fade in and out.</p>
${types('The types', ['Condition', 'PathEquals', 'PathIncludes', 'DerivedEquals', 'EnvEquals', 'PlayerIs', 'LayerOpen', 'Not', 'All', 'Any'])}

<h3 id="params">What you can set on a page: params</h3><p>A <b>param</b> is one thing you can set on a page: the chosen tab, the genres, the sort order, what you typed. It is written in three places, each with its own job:</p>
<ul class="asks two"><li><div>the page\u2019s <code>params</code></div><span>what it is: its type, its options, what it is called</span></li><li>its state policy<span>its value to begin with, and what changes it</span></li><li><div>a ${link('paramControl')}</div><span>where on the page you set it. It names the param: <code>{ bind: 'sort' }</code></span></li></ul>
<p>The value itself is in the page\u2019s state. This is the sort order in Library, in all three:</p>
${code(`params: {\n  sort: ${json(P.sort, 1)}\n},\n\nstatePolicy: {\n  params: {\n    sort: ${json(lib.statePolicy.params.sort, 2)}\n  }\n},\n\nback: {\n  panel: [\n    ${json(sortRow, 2)}\n  ]\n}`, 'js')}
<p>A param is one of these types:</p>
${rows(PARAM_TYPES)}
<p>When a param changes, core asks the backend for the list again with the new values. One with <code>data: false</code> is only about the look, such as grid or list, and isn\u2019t sent.</p>
<p>With <code>scope: 'params.tab'</code>, as above, each tab keeps a value of its own: Music can be sorted by name and Podcasts by year.</p>
<p>With <code>apply: 'onApply'</code> a new value waits until it is applied. Until then it is <b>pending</b>. Library\u2019s range of years waits for its Apply button, and Search waits until you have finished typing.</p>
<p>Options are either written out, or asked from the backend: <code>{ dataSource: 'options:library.genre' }</code>.</p>
${types('Everything a param can say', ['ParamSpec', 'ParamOption', 'ParamType', 'ParamValue', 'NumberRange', 'DateRange', 'ParamApply', 'ParamMotion', 'Params', 'Source', 'DataSourceRef'], true)}

<h3 id="prefs">Settings: prefs</h3><p>A <b>pref</b> is a setting of the whole app, such as the theme or how fast books play. It is written as a param is, with its <code>default</code> beside it:</p>
${code(`prefs: {\n  libraryView: ${json(app.prefs.libraryView, 1)}\n}`, 'js')}
<p>A control shows one with <code>{ pref: 'theme' }</code>, where one for a param says <code>bind</code>. Any value can read one: <code>{ bind: '$prefs.skipSeconds' }</code>. And a param can start from one: Library\u2019s <code>view</code> has <code>defaultPref: 'libraryView'</code>.</p>
<p>Four of them every app has, because core uses them itself: <code>theme</code>, <code>textScale</code>, <code>locale</code> and <code>reducedMotion</code>.</p>
${types('The types', ['PrefSpecs', 'PrefSpec', 'Prefs', 'Theme'])}

<h3 id="policies">What changes a state field: state policies</h3><p><a href="#change">How something changes</a> says what a state policy is: a default, and reactions. A reaction waits for one of two things. The first is an intent, which someone sent. It can be narrowed by what is in it, such as <code>{ type: 'scroll', surface: 'panel' }</code>. The second is something that happened:</p>
${worded('events', namesOf('LifecycleEvent'), EVENTS)}
<p>Then <code>set</code> says what the field becomes: a value, <code>'default'</code>, <code>'toggle'</code> for the opposite, or something the intent brought. This keeps how far Library\u2019s panel is scrolled:</p>
${js(app.statePolicies.back.scroll)}
<p>A stack of pages has a policy too. All it can do is go back to its first page.</p>
${types('The types', ['StatePolicy', 'Reaction', 'LifecycleEvent', 'IntentMatch', 'FromIntent', 'StackPolicy', 'StackReaction', 'SharedStatePolicies', 'PageStatePolicy', 'BackdropPageOwnPolicy', 'AppBarPageOwnPolicy', 'PlayerPageOwnPolicy', 'ParamStatePolicies', 'FindStatePolicy', 'DeckStatePolicy', 'SideMode'])}

<h3 id="intents">What can be asked for: intents</h3><p>A button\u2019s <code>nav</code> is one of these. So is what a component sends, and what a shortcut does.</p>
${worded('intents', namesOf('Intent'), INTENTS)}
<p>The player has <a href="#player">intents of its own</a>.</p>
${types('What each of them holds', ['Intent', ...namesOf('Intent', true)])}

<h3 id="decks">Pages, decks and layers</h3><p>A <b>deck</b> starts at one page. What you open from it goes on top, in a stack, and going back takes it off again. A <b>layer</b> has a stack too, but all its pages are written in it: <code>set</code> has them, and <code>base</code> says which is first.</p>
<p>The pages under <code>pages</code> are templates. An album in a list says <code>opens: { kind: 'page', template: 'collection' }</code>, and core makes a page from that template. <code>title: { from: 'item' }</code> gives it the album\u2019s name, and <code>$opener</code> is the album.</p>
<p>This is the account layer, without its pages:</p>
${js(Object.fromEntries(Object.entries(account).filter(([k]) => k !== 'pages')))}
<ul class="asks two"><li>${c('history')}<span>whether going back closes it (<code>record</code>) or passes it by (<code>ignore</code>). It may differ between a narrow and a wide screen</span></li>
<li>${c('linkTarget')}<span>which deck a page goes on that is opened from here. Left out: the open one. From Now playing it is Browse</span></li>
<li>${c('peek')}<span>what a sheet shows while closed: the little player</span></li>
<li>${c('compact')}<span>on a narrow screen, whether the open sheet hides the bottom bar</span></li>
<li>${c('collapse')}<span>how far a front layer goes down when the back layer is revealed: <code>partial</code> or <code>full</code></span></li></ul>
${types('The types', ['AnyPageConfig', 'PageConfig', 'AnyLayerConfig', 'LayerConfig', 'LayerPages', 'PeekConfig', 'BottomSheetForm', 'HistoryMode', 'HistoryByLayout', 'LinkTarget', 'DeckTarget', 'LayerTarget', 'Origin', 'FrontCollapse', 'ItemLink', 'PageLink', 'LayerPageSpec'])}

<h3 id="lists">How a list is shown: presentations</h3><p>A list, which is a ${link('content')}, has one or more <b>presentations</b>, such as grid and list. <code>view</code> names the param that picks one, by its <code>key</code>. One whose <code>when</code> holds is used whatever that param says. This is Library\u2019s grid:</p>
${js(lib.front.content.presentations[0])}
<p><b>groups</b> put the items under headings, by what is at <code>by</code>: its first letter (<code>initial</code>), its ten years (<code>decade</code>) or as it is (<code>value</code>). The first whose <code>when</code> holds is used. <code>index</code> adds the alphabet at the side. <code>itemAction</code> is what a tap does on an item that opens nothing.</p>
${types('The types', ['PresentationConfig', 'GroupConfig', 'GroupKey', 'ContentParam', 'PresentationKey'])}

<h3 id="small">The small ones</h3>
<p><b>routes</b>: the address of each deck, layer and gate. Library is at <code>/library</code>. <code>params: 'top'</code> adds the params of the page on top.</p>${js(app.routes)}
<p><b>session</b>: what must be done before the app opens. Each <b>gate</b> is a page that shows while its <code>when</code> holds: signed out, not done with getting started, or a permission that is missing.</p>
${types('The types of routes and session', ['RouteTable', 'SessionConfig', 'Gate', 'SessionPredicate', 'PermissionMissing', 'SessionInitial', 'SessionState', 'PermissionStatus', 'SessionEvent', 'SignedIn', 'SignedOut', 'Onboarded', 'PermissionChanged'])}
<p><b>shortcuts</b>: keys, and the intent they send. <code>Mod</code> is Ctrl, or Command on a Mac.</p>${js(app.shortcuts[2])}
<p><b>persist</b>: what is kept when the app is closed. Here: every deck\u2019s stack, each page\u2019s params and how far it was scrolled, and the open layers that have <code>history: 'record'</code>.</p>${js(app.persist)}
<p><b>messages</b>: how many milliseconds a message stays: a plain one, and one that has a button of its own.</p>${js(app.messages)}
<p><b>locales</b>: each language and its direction, <code>ltr</code> for left to right.</p>${js(app.locales.supported.filter(l => /^(en|he)$/.test(l.id)))}
<p><b>breakpoints</b>: below <code>compactMax</code> pixels a screen counts as narrow. <code>minContent</code> is how much room a page must keep for Now playing to stand beside it.</p>${js(app.breakpoints)}
${types('The types of the others', ['Shortcut', 'PersistPolicy', 'MessageTimes', 'LocaleConfig', 'SupportedLocale', 'Direction', 'Breakpoints'])}
<p>What is under <code>dataTypes</code> and <code>dataHandshakes</code> is in <a href="#data">Data</a>.</p></section>`;
}

// the headings, for the page's list of contents
export const CONFIG_PARTS = [['kind', 'kind'], ['values', 'bind, text, derived, if'], ['when', 'when'], ['params', 'params'], ['prefs', 'prefs'], ['policies', 'state policies'], ['intents', 'intents'], ['decks', 'pages, decks, layers'], ['lists', 'presentations'], ['small', 'the small ones']];

// what a data type's field can be, and the types beside it: in the section Data
export const dataFields = ({ types, esc }) => `<p>Each field of a data type says what is in it:</p>
<ul class="asks two">${FIELD_KINDS.map(([a, b]) => `<li><code>${a}</code><span>${esc(b)}</span></li>`).join('')}</ul>
<p>One that isn\u2019t always there says so: <code>{ kind: 'link', optional: true }</code>.</p>
<p>A handshake says where the backend has something (<code>path</code>), what to send along (<code>asks</code>) and which data types come back (<code>gives</code>). Where the backend has another name for a field, <code>fields</code> says which.</p>
${types('The types', ['DataTypeConfig', 'DataFieldKind', 'DataFieldConfig', 'DataHandshakeConfig'])}`;
