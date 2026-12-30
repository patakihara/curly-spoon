// What a drawing file (<Name>.dc.html) is given besides its component's own props: all of it about drawing, none of it about the
// app. platforms/web/draw.js fills it in for every node. tools/typecheck.mjs holds each drawing file to this and to its component.

type Fn = (...args: any[]) => any;
type Steps = Record<string, any>;         // a component's own small animations, by name
type Looks = Record<string, any>;         // another component's sizes and colours

// a node in a slot, drawn: `is` says which drawing file draws it
export interface DrawnNode { key: string; contract: string; variants: Record<string, string>; dc: string; is: Record<string, boolean>; shown: boolean; surface: string; props: any }

// P: its props · V: its sizes and colours · S: its slots · E: its events · L: the parts another component draws
export type Drawn<P, V, S extends string, E extends string, L extends string> = P & Helpers<V> & {
  slots: { [K in S]?: DrawnNode[] };
  on: { [K in E]?: Fn };
  partVisuals: { [K in L]?: Looks };
  partMotions: { [K in L]?: Steps };
};

export interface Helpers<V> {
  visuals: V & { enlarged?: boolean };    // enlarged: the user's text size is larger than usual, so its texts may wrap
  stateVisuals: Record<string, V>;        // its look in each of its states
  placeholderVisuals: any;                // its look while the content loads
  symbolVisuals: Looks;                   // an icon's look on this surface
  symbolMotions: Steps;
  motions: Steps;
  animate: any;                           // plays its own small animations
  reduced: boolean;                       // the user wants less motion
  nodeKey: string;
  component: string;
  children: any;                          // what stands inside it where it is placed
  itemId: string;                         // the item a card or row is for
  // hover, press and focus (interactive.js)
  id: string;
  label: string;
  dim: number;
  resolve: Fn;
  look: Fn;
  activate: Fn;
  ixFor: Fn;                              // the same, for a piece it draws itself
  optionProps: any[];                     // the same, for each of its options
  // sizes and places on the screen
  measure: Fn;
  rectOf: Fn;
  imageCss: Fn;
  scroller: any;
  reorder: Fn;
}
