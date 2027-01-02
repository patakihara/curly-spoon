// What the state policies and the two rules of actions do, in core.js alone. node rules.mjs
import { readFileSync } from 'node:fs'; import { createCore } from './core.js'; import { backendOf } from './backend.js'; import { formatMessage } from '../../../core/navigation.js';
import { data } from '../../../app/fake-backend.js';
const json = f => JSON.parse(readFileSync(new URL(f, import.meta.url))), T = { ...json('../../../app/texts/en.json'), ...json('texts.json') };
const say = (id, a) => formatMessage(T[id], a, 'en'), c = createCore(json('app.json'), backendOf(data, say, x => x), say, { 'app/place.value': 'library' });
const P = () => c.app().page, of = n => [...P().back.shows, ...P().front.shows].find(x => x.name === n), opt = (n, v) => of(n).options.find(x => x.value === v), filter = n => of('filters').filters.find(x => x.name === n);
let bad = 0; const is = (what, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log('NO ', what, a, 'not', b); } else console.log('yes', what); };
is('the back layer starts covered', P().open, false); opt('tab', 'music').pick(); is('the tab pressed again reveals it', P().open, true); opt('tab', 'podcasts').pick(); is('another tab leaves it', P().open, true);
opt('tab', 'music').pick(); filter('genre').options[0].pick(); is('a filter narrows', of('filters').narrowing, 1); is('and can be cleared', !!of('filters').clear, true);
opt('tab', 'podcasts').pick(); is('each tab keeps its own filters', of('filters').narrowing, 0); is('with nothing picked there is no clear', !!of('filters').clear, false);
opt('tab', 'music').pick(); is('the first tab still has its own', of('filters').narrowing, 1); of('filters').clear.do(); is('cleared', of('filters').narrowing, 0);
is('artists and albums have genres', !!filter('genre'), true); filter('kind').pick('playlists'); is('playlists have none: the backend says so', !!filter('genre'), false);
opt('view', 'list').pick(); opt('tab', 'audiobooks').pick(); is('list or grid is per tab, and starts as the setting says', of('view').value, 'grid');
if (!P().open) P().toggleOpen.do(); c.app().choices.place.pick('library'); is('the place pressed again covers it', P().open, false);
is('the title has the total', P().front.title, `Your books (${of('entries').total})`); is('an offer that would change nothing is not there', of('entries').offers, undefined);
console.log(bad ? bad + ' wrong' : 'all as written'); process.exit(bad ? 1 : 0);
