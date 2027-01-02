import type { Contract, ControlSchema, ActionSchema, FrontLayerSchema, DeckSchema, EntrySchema } from './schemas';
// what an app component is given, for a few of them: made by the one rule, and checked here
declare const c: Contract<ControlSchema>, a: Contract<ActionSchema>, f: Contract<FrontLayerSchema>, d: Contract<DeckSchema>, e: Contract<EntrySchema>;
const label: string | undefined = c.label; const aLabel: string = a.label; const now: string | number | boolean | null | object = c.now;
const title: string | undefined = f.title; const first = f.actions!['filter'].label; const n: string = d.label; const sel: boolean = d.selected; const t: string = e.title; const q: 'all' | 'some' | 'nothingIs' = e.queued;
// @ts-expect-error a policy is not in a contract
d.changes;
export { label, aLabel, now, title, first, n, sel, t, q };
