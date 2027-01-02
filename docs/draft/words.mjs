// The draft at the top of the API page (docs/api-page/build.mjs puts it there). Its examples are read from the files in tree/ and ideas/. auto/ has the contracts by rules.
import { readFileSync } from 'node:fs';
const json = f => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
// JSON that stays on one line where it fits
const show = (v, ind = '', w = 84) => {
  const flat = JSON.stringify(v, null, 1).replace(/\n\s*/g, ' ');
  if (v === null || typeof v !== 'object' || ind.length + flat.length < w) return flat;
  const q = ind + '  ', e = Array.isArray(v) ? v.map(x => show(x, q)) : Object.entries(v).map(([k, x]) => `"${k}": ${show(x, q)}`);
  return Array.isArray(v) ? `[\n${e.map(x => q + x).join(',\n')}\n${ind}]` : `{\n${e.map(x => q + x).join(',\n')}\n${ind}}`;
};
export function draftSection(code) {
  const hires = json('ideas/hires/hires.json'), trees = json('tree/redraw/component-trees.json'), js = (k, v) => code(`"${k}": ${show(v)}`, 'js');
  const little = json('ideas/children/draw/composition.json').components.littlePlayer.with;
  return `<section id="draft"><h2>Draft: how it all works together</h2>
<p><b>A draft, not built. Sofia hasn't agreed to it yet.</b> Everything below this section still describes what the repo has. The draft and its tests are in <code>docs/draft/</code>.</p>
<h3>The parts</h3>
<ul>
<li><b>The app-config</b> says what there is: pages, and the objects on them.</li>
<li><b>A schema</b> says what an object has: config, data, state, computed and needs.</li>
<li><b>Its contract</b> follows from that by rules. It says what is shown, which children there are, and what can be asked for.</li>
<li><b>A bare component</b> is a tree of basic pieces, such as a row, a text and an image. It knows nothing of the app.</li>
<li><b>An app component</b> is a small tree of bare components that fulfils one contract. It was called a hire.</li>
<li><b>The defaults</b> name one app component for each contract.</li>
</ul>
<h3>How a screen gets drawn</h3>
<ol>
<li>Start with an object, such as Library's header.</li>
<li>Find its app component. Does the tree around it name one? Otherwise, take the default.</li>
<li>Its bare component is drawn, with what the contract gives.</li>
<li>Do the same for each of its children.</li>
</ol>
<p>That is all of it. Nothing further out is ever read.</p>
<h3>An app component</h3>
<p>This one fulfils the contract of a header. <code>contract</code> is the one it fulfils and <code>bareComponent</code> is what draws it. What has the same name on both sides connects by itself.</p>
${js('deckHeader', hires.deckHeader)}
<p><code>start</code>, <code>middle</code>, <code>title</code> and <code>end</code> are the bare component's slots, and they say which children go there. <code>rest</code> is every child that has no place yet.</p>
<h3>The types of an app component</h3>
<p>Written here without their generics. The full ones are in <code>docs/draft/ideas/hires/types.ts</code>, and all 116 app components are checked against them. One doesn't pass: it uses one name for two things.</p>
${code(`// what draws an object
type AppComponent = Tree | Like | Choice

interface Tree {
  contract: ContractName
  bareComponent: BareComponentName
  // then any part of the bare component
  [prop]:  '$title' | { words: TextId }
         | { first: '$text', else: TextId }
  [slot]:  (ItemName | 'rest')[] | Use
  [event]: IntentName
         | { send: IntentName, apply: true }
  // and any child of the contract
  [child]: ForChild
}

// the same as another, except for what it says here
interface Like {
  like: AppComponentName
  bareComponent?: BareComponentName
  [any part or child]: … | null
}

// one of several, by a value
interface Choice {
  contract?: ContractName
  by: 'width' | '$type' | '$name' | …
  is: { [value]: Use }
}

// by name, or written in place
type Use = AppComponentName | AppComponent

// for all of them, by a value, or by name
type ForChild = Use
  | { by: …, is: { [value]: ForChild } }
  | { [item name]: Use }`)}
<h3>Exceptions</h3>
<p>An exception is an app component naming another one for one of its own children. In the one above, <code>items</code> does that: <code>search</code> gets <code>searchButton</code>, where other buttons get their default, <code>iconAction</code>.</p>
<p>Some exceptions depend on a value, such as how wide the screen is or what sort of control it is. They all look the same:</p>
${js('nav', hires.nav)}
<p>A page that differs is an app component that is like another one. Library differs in one thing, how you pick the sort order:</p>
${js('library', hires.library)}
<h3>A contract follows from its schema</h3>
<p><b>Being thought over again.</b> The rules needed exceptions, such as <code>inner</code>, and Sofia turned those down. Which objects there are at all is open too.</p>
<p>Nobody writes a contract. You write what an object has, and five rules give its contract. This is all there is to write for a front header:</p>
${code(`interface FrontHeaderSchema {
  config: FrontHeaderConfig
  needs: FrontHeaderNeeds
}
interface FrontHeaderConfig {
  title: Words
  items: HeaderItemConfig[]
}
interface FrontHeaderNeeds {
  expanded: By<boolean, 'toggleExpanded'>
}`)}
<p>And this comes out:</p>
${code(`props:    title, expanded
children: items
may ask:  toggleExpanded`)}
<p>The rules:</p>
<ol>
<li>A value becomes a prop, with the same name.</li>
<li>Another object, or a list of them, becomes a child.</li>
<li>An action must be something you can press.</li>
<li>A value that can be changed says by which intents, once. Whoever has the value may ask for them. That is the <code>By</code> above.</li>
<li>Two parts stay out of the contract: <code>inner</code> is core's own, and <code>offers</code> is for the objects inside this one.</li>
</ol>
<p>So a schema has two new parts, <code>inner</code> and <code>offers</code>. What only core reads goes in <code>inner</code>, such as when a button shows. Here is a button:</p>
${code(`interface ButtonSchema {
  config: ButtonConfig
  inner: ButtonInner
}
interface ButtonConfig {
  label: Words
  text?: Words
  checked?: Flag
  action: Actions
}
interface ButtonInner {
  config: { kind: 'button', name: ItemName, when?: Condition }
}`)}
<p>In <code>app-config.json</code> they stand together, as they do today.</p>
<h3>What a schema must have</h3>
<ul>
<li>Each state has a policy of the same name.</li>
<li>Each need is offered by something around the object.</li>
<li>One name means one thing. If both the data and core have a <code>title</code>, core's is the same title, put into words.</li>
<li>A place for a page takes anything that has what a page must have. There is no list of kinds.</li>
</ul>
<h3>A contract is fulfilled whole</h3>
<p>A bare component must take everything that is the object's own, if it is there. <code>subtitle?</code> means that a song may have none. If it has one, the bare component must take it.</p>
<p>Only a need may be left out, because it isn't the object's own. That is why a card can have no menu button: the menu belongs to the list, and a song only finds it there. With this, <code>item</code> stays one contract.</p>
<h3>Needs stay, but nobody passes them on</h3>
<p>A need is something an object uses but doesn't own. A front header needs to know whether the back layer is open. Today every holder has to hand it down, even one that never uses it. In this draft, core finds it in the nearest object around that offers it. Here that is the backdrop page.</p>
<p><b>Being thought over again.</b> Sofia: if something is needed that doesn't come from an ancestor, the schemas aren't written well. Two values are like that today: whether the back layer is open, which the front layer needs, and what is in the list, which the header above it needs. Both should belong to the page.</p>
<h3>Children, and when they need a slot</h3>
<p>A child is another object that belongs to this one. For 30 of the 49 kinds of children, the config holds it. The others come from the backend or from core, such as the songs of a list, or stand in another object's config.</p>
<p>A child's contract can be filled in two ways: by an app component of its own, which goes in a slot, or by the same bare component, without a slot. The little player does both. The song is a child of its header, and the little player shows its title and picture itself. The buttons go in a slot.</p>
${js('littlePlayer', { contract: 'header', bareComponent: 'nowPlaying', with: little, controls: ['rest'], open: 'sheetLayer.openLayer' })}
<ul>
<li><b>Without a slot</b>, when there is only one, and it is just words or a picture.</li>
<li><b>With a slot</b>, when there can be many or of different kinds, when it is also drawn elsewhere, or when it is pressed.</li>
</ul>
<h3>A bare component</h3>
<p>This is <code>backHeader</code>, whole. <code>$</code> is something it is given, <code>@</code> is a value of its look.</p>
${js('backHeader', trees.backHeader)}
<h3>What was tried</h3>
<ul>
<li><b>The app components</b> were written for the whole app: 116 of them, in 175 lines. For all 28,050 objects drawn on every kind of screen, they pick the same bare component, settings and places as today. The choices were compared. Nothing was drawn from them yet.</li>
<li><b>Repeating:</b> with each page written out whole, 114 of 275 entries would say again what another page says.</li>
<li><b>Contracts by rules:</b> a copy of the whole app ran on them. All 10,454 objects in 58 screens were the same as today, and 33 pictures didn't differ by a pixel. There, 92 of today's 93 props came out by themselves, and the last one only has another name.</li>
<li><b>Less to write:</b> in that copy the schemas went from 448 lines to 35, plus about 60 for the rules and for marking what is core's own. A new field is written in one place. The copy marks core's own fields on their types. The form shown above was only tried as types, for all 29 contracts.</li>
<li><b>Whole contracts:</b> 29 app components still leave out 36 things. Some are real mistakes, such as tiles that draw artists as squares.</li>
<li><b>Needs:</b> in the same copy nothing is handed down any more.</li>
<li><b>The little player</b> was drawn without a slot for its song, and looks the same.</li>
<li><b>Bare components as trees:</b> Library and Now playing were drawn from them earlier, and looked and moved nearly as today.</li>
</ul>
<h3>Undecided</h3>
<ul>
<li>The 36 things left out: which to fix, and which to move to <code>inner</code>.</li>
<li>33 app components only swap one bare component for another. They could go if a slot could name a bare component directly.</li>
<li>Where icons belong.</li>
</ul>
<p>Each of these was tried on its own, not yet all together.</p></section>`;
}
