// each way of making contracts mandatory: how many hires still leave something out. node forms.mjs
import { data } from './count.mjs';
// (a) split: what the app-config or the data already tells apart becomes a contract of its own. '|' = either is enough (the same fact in two forms)
const thing = ['title', 'subtitle', 'image', 'shape', 'placeholder', 'progress', 'badge', 'dot', 'dimmed', 'label', 'action()'];
export const SPLIT = {
  item: { Shelf: ['title', 'subtitle', 'opens', 'entries[]', 'action()'], Card: thing, Row: [...thing, 'note', 'number', 'done', 'past', 'current', 'opens', 'actions[]', 'more[]', 'move[]'], Feature: [...thing, 'description', 'reason', 'actions[]', 'more[]'], Line: ['title', 'subtitle', 'current', 'ahead', 'note', 'action()'] },
  paramControl: { Choice: ['value|summary', 'options|openOverlay()', 'label', 'setParams()|openOverlay()'], Choices: ['value', 'options', 'label', 'openMore[]', 'toggleParam()'], Typed: ['value', 'label', 'placeholder', 'options', 'setParams()', 'applyParams()', 'editParam()'], Range: ['value', 'label', 'min', 'max', 'step', 'setParams()|openOverlay()'], Flag: ['value', 'label', 'description', 'setParams()'] },
  button: { Button: ['label', 'announce', 'action()'], Toggle: ['label', 'announce', 'action()', 'checked', 'state'], Value: ['label', 'text', 'action()'] },
  overlay: { Dialog: ['title', 'body', 'confirm[]', 'cancel[]', 'closeOverlay()'], Menu: ['items[]', 'sentBy', 'closeOverlay()'], Message: ['text', 'action[]'] },
};
const WHICH = { item: { carousel: 'Shelf', tileGrid: 'Shelf', rowShelf: 'Shelf', featureList: 'Shelf', carouselEntry: 'Card', tile: 'Card', gridCard: 'Card', featureCard: 'Feature', lyricLine: 'Line', '*': 'Row' },
  paramControl: { switchRow: 'Flag', choiceRow: 'Choice', singleSelectChips: 'Choice', tabs: 'Choice', sheetTabs: 'Choice', dropdown: 'Choice', checklistOne: 'Choice', multiSelectChips: 'Choices', checklist: 'Choices', rangeField: 'Range', dateField: 'Range', searchField: 'Typed', suggestionList: 'Typed' },
  button: { accountOrClose: 'Toggle', shuffleButton: 'Toggle', repeatButton: 'Toggle', subscribeButton: 'Toggle', choiceMenuItem: 'Toggle', sleepMenuItem: 'Toggle', peekPlayPause: 'Toggle', playPauseFab: 'Toggle', speedButton: 'Value', sleepButton: 'Value', playRowButton: 'Value', backButton: 'Value', forwardButton: 'Value', '*': 'Button' },
  overlay: { dialog: 'Dialog', menu: 'Menu', menuSheet: 'Menu', snackbar: 'Message' } };
const IN = (takes, p) => p.split('|').some(x => takes.includes(x));
const partsOf = (c, h) => SPLIT[c] ? SPLIT[c][WHICH[c][h] || WHICH[c]['*']] : data[c].parts;
// each form: the parts a hire must take
const some = (...cs) => (c, h) => (cs.includes(c) ? partsOf(c, h) : data[c].parts).filter(p => p === 'action()' || (p.includes('|') ? 1 : data[c].hires[h].lost[p]) || data[c].hires[h].takes.includes(p));
// what was decided on reading the 31: facts said twice go from the contract, or count as taken where they are
const TWICE = { paramControl: ['label', 'summary'], destination: ['selected'], sheetLayer: ['label'] };
const FORMS = {
  'today: all of it': (c, h) => data[c].parts,
  '(a) split only': partsOf,
  '(b) ? where some hire leaves it out': (c, h) => data[c].parts.filter(p => Object.values(data[c].hires).every(x => x.takes.includes(p))),
  '(f) all that is there (58 scenes)': (c, h) => data[c].parts.filter(p => data[c].hires[h].lost[p] || p.endsWith('()') && p === 'action()'),
  '(f) + item split': some('item'), '(f) + item and paramControl split': some('item', 'paramControl'),
  '(d) the hire names what it leaves out': (c, h) => data[c].parts,
  '(a)+(f) split, all that is there': (c, h) => partsOf(c, h).filter(p => p === 'action()' || p.split('|').every(x => x.endsWith('()') || data[c].hires[h].lost[x] !== undefined || data[c].hires[h].takes.includes(x))),
};
for (const [f, must] of Object.entries(FORMS)) { let hires = 0, parts = 0, sum = 0; const where = {}; for (const [c, D] of Object.entries(data)) for (const [h, x] of Object.entries(D.hires)) { const m = must(c, h), left = m.filter(p => !IN(x.takes, p)); sum += m.length; if (left.length) { hires++; parts += left.length; where[c + '.' + h] = left.join(' '); } }
  console.log(f.padEnd(40), 'hires failing', hires, '· parts', parts, '· demanded', sum); if (process.argv[2] && f.startsWith(process.argv[2])) console.log(where); }
