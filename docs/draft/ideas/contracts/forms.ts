// The recommended form, small: a thing may have several contracts · a hire fulfils one, whole · `?` = the thing may lack it · needs are found around.
type V = string | number | boolean | null;
// ── needs: a thing says what it must find; what is around says what it offers; nobody passes
interface Offers { backdropPage: 'params' | 'title' | 'expanded'; backLayer: 'progress' | 'openMore'; appBarPage: 'params' | 'title' | 'progress' | 'findOpen'; frontLayer: 'findOpen'; sheetLayer: 'params'; content: 'itemAction' | 'itemMore' }
type Found<Around extends keyof Offers> = Offers[Around];
type Needs<N extends string, Around extends keyof Offers> = [Exclude<N, Found<Around>>] extends [never] ? true : { nothingAroundOffers: Exclude<N, Found<Around>> };
const inBackdrop: Needs<'expanded' | 'findOpen', 'backdropPage' | 'frontLayer'> = true;
// @ts-expect-error a front header anywhere else: nothing around offers `expanded`
const elsewhere: Needs<'expanded' | 'findOpen', 'appBarPage'> = true;
// ── item: one thing, several contracts
interface Item {
  card: { title: V; subtitle?: V; image?: V; shape: V; placeholder: V; progress?: V; badge?: V; dot?: V; dimmed?: V; action: 1 };
  row: Item['card'] & { number?: V; done?: V; past?: V; current: V; note?: V; more: 1; actions?: 1; move?: 1 };
  feature: Item['card'] & { description?: V; reason?: V; more: 1; actions?: 1 };
  shelf: { title: V; subtitle?: V; entries: 1; action?: 1 };
  line: { title: V; current: V; ahead: V; note?: V; action: 1 };
}
// a hire takes all of the contract it says it is for, `?` or not: `?` is about the thing, never about the component
type Hire<K extends keyof Item> = { for: `item.${K}`; takes: { [P in keyof Item[K]]-?: 1 } };
const gridCard: Hire<'card'> = { for: 'item.card', takes: { title: 1, subtitle: 1, image: 1, shape: 1, placeholder: 1, progress: 1, badge: 1, dot: 1, dimmed: 1, action: 1 } };
// @ts-expect-error tile today: no shape, no placeholder, no badge
const tile: Hire<'card'> = { for: 'item.card', takes: { title: 1, subtitle: 1, image: 1, progress: 1, dot: 1, dimmed: 1, action: 1 } };
// @ts-expect-error a card given where a row is asked for
const asRow: Hire<'row'> = gridCard;
// @ts-expect-error a part the contract has not
const extra: Hire<'line'> = { for: 'item.line', takes: { title: 1, current: 1, ahead: 1, note: 1, action: 1, image: 1 } };
