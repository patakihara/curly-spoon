// The words this config needs that today's doesn't have, made in every language out of today's: what was a condition around two texts is one text that picks.
import { readFileSync } from 'node:fs';
const R = new URL('../../../', import.meta.url), json = p => JSON.parse(readFileSync(new URL(p, R)));
const args = (t, o) => Object.entries(o).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), t);
export const made = (T, L) => {
  const pick = (v, cases, other) => `{${v}, select, ${Object.entries(cases).map(([k, t]) => `${k} {${t}}`).join(' ')} other {${other}}}`, tab = T['sheet.empty'], lyr = tab.match(/lyrics \{([^}]*)\}/)[1], none = tab.match(/other \{([^}]*)\}/)[1];
  const o = {
    'play.label': pick('begun', { true: T['action.resume'] }, T['menu.play']),
    'podcast.subscribe': pick('subscribed', { true: T['show.subscribed'] }, T['show.subscribe']),
    'search.suggested': pick('typed', { none: T['search.popular'] }, T['search.suggestions']),
    'search.header': pick('query', { none: T['header.count'] }, T['search.results']),
    'settings.network': pick('wifiOnly', { true: T['settings.wifiOnly'] }, T['settings.anyNetwork']),
    'settings.shown': T['settings.librarySummary'].replace('yes {', 'true {'),
    'sleep.label': pick('sleep', { off: T['sleep.timer'], trackEnd: T['sleep.runningTrackEnd'] }, T['sleep.running']),
    'sleep.option': pick('option', { trackEnd: T['sleep.trackEnd'], off: T['sleep.off'] }, T['sleep.minutes'].replace('{minutes,', '{option,')),
    'drawer.toggle': pick('expanded', { true: T['drawer.close'] }, T['drawer.open']),
    'player.playPause': pick('playing', { true: T['player.pause'] }, T['player.play']),
    'player.noLyrics': pick('playing', { none }, lyr),
    'person.collections': pick('domain', { audiobooks: T['library.kind.books'], podcasts: T['library.kind.shows'] }, T['library.kind.collections'] || T['search.kind.albums']),
    'person.tracks': pick('domain', { audiobooks: T['library.kind.chapters'], podcasts: T['library.kind.episodes'] }, T['search.kind.songs']),
    'repeat.off': T['sleep.off'], 'repeat.all': T['browse.all'], 'repeat.one': '1'
  };
  for (const [k, n] of [['en', 'English'], ['fi', 'Suomi'], ['de', 'Deutsch'], ['pt', 'Português'], ['he', 'עברית']]) o['language.' + k] = n;
  for (const n of [100, 115, 130, 150]) o['percent.' + n] = args(T['pref.percent'], { percent: n });
  return o;
};
export const TEXTS = {}, MADE = {};
for (const L of ['en', 'fi', 'de', 'pt', 'he']) { const T = { ...json(`design/texts/${L}.json`), ...json(`app/texts/${L}.json`) }; MADE[L] = made(T, L); TEXTS[L] = { ...T, ...MADE[L] }; }
