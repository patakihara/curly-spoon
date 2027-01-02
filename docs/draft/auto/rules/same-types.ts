// The props that kept their name: is their type still today's? (null and "may be missing" count as one) Any line that differs is an error here.
import type * as A from './today'; import type { ContractOf, Thing } from './rules'; import type { Things } from './things';
type N<V> = [Exclude<V, null | undefined>]; type Same<X, Y> = [N<X>, N<Y>] extends [N<Y>, N<X>] ? true : false;
type Old = { button: A.ButtonSchema; logo: A.LogoSchema; text: A.TextSchema; switch: A.SwitchSchema; find: A.FindSchema; detail: A.DetailSchema; seek: A.SeekSchema; header: A.HeaderSchema; frontHeader: A.FrontHeaderSchema; paramControl: A.ParamControlSchema; paramControlRow: A.ParamControlRowSchema; paramControlMore: A.ParamControlMoreSchema;
  card: A.ItemSchema; row: A.ItemSchema; feature: A.ItemSchema; shelf: A.ItemSchema; line: A.ItemSchema; contentState: A.ContentStateSchema; content: A.ContentSchema; backLayer: A.BackLayerSchema; frontLayer: A.FrontLayerSchema; pageSheet: A.PageSheetSchema; sheetLayer: A.SheetLayerSchema; drawerLayer: A.DrawerLayerSchema; fullscreenLayer: A.FullscreenLayerSchema; dialog: A.OverlaySchema; menu: A.OverlaySchema; snackbar: A.OverlaySchema; destination: A.DestinationSchema; navigation: A.NavigationSchema; app: A.AppSchema };
type New<T> = T extends Thing ? ContractOf<T>['props'] : never; type P<T> = A.PropsOf<T>;
type Diff = { [K in keyof Old]: { [F in keyof New<Things[K]> & keyof P<Old[K]>]-?: Same<New<Things[K]>[F], P<Old[K]>[F]> extends true ? never : [K, F, New<Things[K]>[F], P<Old[K]>[F]] }[keyof New<Things[K]> & keyof P<Old[K]>] }[keyof Old];
export type Count = { [K in keyof Old]: `${K}.${keyof New<Things[K]> & keyof P<Old[K]> & string}` }[keyof Old];
type None<T extends never> = T; export type AllSame = None<Diff>;
