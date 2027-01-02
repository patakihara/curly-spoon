// The draft at the top of the API page (docs/api-page/build.mjs puts it there). Its examples are read from the files in tree/.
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
  const app = json('tree/redraw/composition.json').components, trees = json('tree/redraw/component-trees.json'), js = (k, v) => code(`"${k}": ${show(v)}`, 'js');
  const { start, middle, title, end, ...rest } = app.deckHeader;
  return `<section id="draft"><h2>Draft: components as trees</h2>
<p><b>A draft, not built. Sofia hasn't agreed to it yet.</b> Everything below this section still describes what the repo has. The draft and its tests are in <code>docs/draft/tree/</code>.</p>
<h3>The idea</h3>
<p>A component is a tree of smaller ones, as in Flutter. At the bottom are a few basic pieces, such as a row, a column, a text and an image. They are all that a phone or a browser has to know how to draw.</p>
<ul>
<li><b>The app-config</b> says what there is. It needs no new fields. One name has to change, and a dialog's buttons get shorter.</li>
<li><b>A contract</b> says what of it is shown, and what can be asked for.</li>
<li><b>The composition</b> says which components show it, and what goes where in them. It is a tree of components.</li>
<li><b>A component</b> says how it is arranged and what it looks like. It is a tree of basic pieces. Today its arrangement is only in its <code>.dc.html</code> file.</li>
</ul>
<h3>A contract has children, a component has slots</h3>
<p>Children are what belongs to a thing: a front header has items. A slot is a place in a component: its start, its title, its end. The composition puts the children into the slots.</p>
${code(`interface FrontHeader {
  config: FrontHeaderConfig
  contract: {
    props: {
      title: From<'config.title'>
      expanded: From<'backdropPage.state.back.expanded'>
    }
    children: { items: Child<Named, 'config.items'>[] }
    intents: Sends<'toggleExpanded'>
  }
}`)}
<p>Config, data, state, statePolicy, computed and contract stay as they are. Needs are gone: a path may also start at a thing around this one, as <code>expanded</code> does here. <code>Named</code> is anything with a name, so there is no list of which kinds may be an item.</p>
<p>What is always there isn't a child. The arrow of a front header is one: the composition puts it in a slot itself, and pressing it asks for <code>toggleExpanded</code>.</p>
<h3>The composition</h3>
<p>This is the header of Library and the other decks. <code>for</code> is the thing it shows, <code>use</code> the component, and the rest are that component's slots.</p>
${js('deckHeader', { ...rest, start, middle, title, end })}
<p><code>left</code> means every item that has no place yet. What has the same name on both sides connects by itself. So a hire is no longer a thing of its own: it is a tree with one component in it.</p>
${js('tonalButton', app.tonalButton)}
<h3>A component</h3>
<p>And this is that <code>backHeader</code>, whole. <code>$</code> is something it is given, <code>@</code> is a value of its look.</p>
${js('backHeader', trees.backHeader)}
<p>Its height goes from one value to the other as you scroll.</p>
<h3>Animations</h3>
<p>The rules in <code>choreography.json</code> stay as they are. A piece of a tree that moves has a name, and the rule uses that name, as it does today.</p>
<h3>What was tried</h3>
<ul>
<li><b>Library on a phone</b> was drawn from these trees, with the app's own core behind it, in 40 states: dark, light, Hebrew and larger text. At most 0.9% of a picture differs from today's. Nearly all of that is one line under the header that today's has and the trees don't.</li>
<li><b>Now playing</b> was drawn on a phone and on wide screens, with its opening, its closing and the covers that fly into the little player. On a phone everything moves as today. On a wide screen only the cover differs, when the player closes: today it shrinks into a corner where nothing is, which is a fault.</li>
<li><b>Speed:</b> changing something took 35 to 70% less time than today. The very first drawing took longer. Today's also gets its animations ready in that time, so the two can't be compared exactly.</li>
</ul>
<h3>What it costs</h3>
<ul>
<li><b>Sizes.</b> Core asks the composition for some sizes before anything is drawn. It would have to ask the tree.</li>
<li><b>Each platform</b> still needs its own code for the basic pieces, for scrolling and for playing animations.</li>
<li><b>The type check doesn't see everything.</b> Drawing Library showed four mistakes that it had passed, such as “More” being read aloud as “Genre”. That one came from names connecting by themselves.</li>
</ul>
<h3>Undecided</h3>
<ul>
<li>One contract, <code>item</code>, serves every row and card, so a card leaves out about 16 parts of it.</li>
<li>Where icons belong. In the draft, the composition has one list that gives each name its icon.</li>
</ul>
<h3>Not tried</h3>
<p>The other pages, moving songs in the queue, lyrics that follow the song, a real phone, and any platform but the web.</p></section>`;
}
