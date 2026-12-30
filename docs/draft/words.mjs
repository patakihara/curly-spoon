// The draft at the top of the API page (docs/api-page/build.mjs puts it there). Its examples are read from the files beside this one.
import { readFileSync } from 'node:fs';
const json = f => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8')), text = f => readFileSync(new URL(f, import.meta.url), 'utf8');
export function draftSection(code) {
  const lib = json('library.json'), src = text('composition.json');
  const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error('draft: no ' + from); return src.slice(a, b).split('\n').map(l => l.replace(/^ {4}/, '')).join('\n').trim().replace(/,$/, ''); };
  const one = v => JSON.stringify(v, null, 1).replace(/\n\s*/g, ' ').replace(/\[ /g, '[').replace(/ \]/g, ']');
  const line = (k, v) => `"${k}": {\n${Object.entries(v).map(([a, b]) => `  "${a}": ${one(b)}`).join(',\n')}\n}`, js = s => code(s, 'js');
  return `<section id="draft"><h2>Draft: a simpler shape</h2>
<p><b>A draft, not built. Sofia hasn't agreed to it yet.</b> Everything below this section still describes what the repo has. The draft is in <code>docs/draft/</code>, with the checks that tried it on the real app.</p>
<h3>The idea</h3>
<p>There are four questions, and each has one place that answers it.</p>
<ul>
<li><b>What is there?</b> The app-config.</li>
<li><b>What can be shown of it, and what can be asked for?</b> Its contract.</li>
<li><b>What draws it, and what goes where?</b> The composition.</li>
<li><b>What does it look like, and how does it move?</b> The component.</li>
</ul>
<p>Before writing anything, ask which question it answers. It goes in that place, once, under a name. Everywhere else only uses the name.</p>
<p>What is always so isn't written in the app at all. Every dialog has two buttons, so an app writes only what they say and do.</p>
<p>To see whether something is in the right place: with another look, the app-config stays the same. In another app, the components do.</p>
<h3>The app-config</h3>
<p>A page says what each of its things is, once. Its layers then only list names. This is Library's back layer, all of it:</p>
${js(line('back', lib.back))}
<p>And this is one of those names, <code>sort</code>:</p>
${js(line('sort', lib.params.sort))}
<p>It has its value to begin with, that each tab keeps its own, and when it shows. Today those are in three places. Library goes from 307 lines to ${text('library.json').trim().split('\n').length}, and says exactly the same.</p>
<h3>A contract</h3>
<p>It has only names. Each must be something the thing itself has, and the type check sees to that. The arrow of a front header is always there, so it isn't in the contract: the component draws it, and asks for <code>toggleExpanded</code>.</p>
${code(`type FrontHeaderContract = Contract<FrontHeader, {
  props: 'title' | 'expanded'
  children: 'items'
  intents: 'toggleExpanded'
}>`)}
<p>Any thing with a name can be one of the <code>items</code>. There is no list of which kinds may.</p>
<h3>The composition</h3>
<p>It is written as the app nests, and only where something differs. To find what draws a thing, start where it is and look outwards. The first answer counts, and a name counts before what sort of thing it is.</p>
${js(cut('"overlay": {', '    "paramControlRow": "panelRow"'))}
<p>So a button in an overlay is a <code>menuItem</code>, but <code>confirm</code> is a <code>filledButton</code>. Where a header's things go is written here too:</p>
${js(cut('\n    "backLayer": {', '      "paramControlRow"').replace(/,?\s*$/, '\n} }'))}
<p>One list gives each name its icon, such as <code>"filter": "filter"</code>.</p>
<h3>A hire</h3>
<p>It says which name is which, and nothing else. There is one for each component and the contract it fills. A look is never in it: a tonal button is a component of its own, <code>tonalButton</code>, which extends <code>button</code>.</p>
<h3>What was tried</h3>
<ul>
<li><b>The composition</b> was tried on 58 screens. For all 9,794 things drawn in them, it picks the same component, settings, icon and places as today. It has ${src.trim().split('\n').length} lines. Today's composition and hires have 4,371.</li>
<li><b>Library's app-config</b>, written out in full, is the same as today's.</li>
<li><b>Not tried yet:</b> the other pages, the contracts apart from this one, and the hires. By count, 149 hires become 82. The draft also needs about 30 small components like <code>tonalButton</code>.</li>
<li><b>Still in the draft's composition:</b> the buttons that are always there, such as <code>confirm</code>. They go once their components draw them.</li>
</ul></section>`;
}
