/**
 * What the shell's own controls do, as 11-front.md's "Shell and navigation" says, in one place
 * both apps' page generators read, so the web and Android cannot wire them differently. Each
 * generator only spells an action in its own language.
 *
 * - ✕ returns to whatever opened the page, or, with nothing under it, to the home of the
 *   destination it lights (Browse for a page that lights none). A player sheet closes the same
 *   way, to the page under it.
 * - The bottom bar and the rail open the destination tapped, on its own stack as it was left.
 * - They light the destination whose stack holds the page, the one it was opened from, and the
 *   destination the page lights only when nothing is under it; a page at the rail's foot lights
 *   itself.
 * - The rail's hamburger collapses the labelled rail to the icon rail and back, and it stays so
 *   from page to page.
 * - The mini-player opens Now Playing, in the player panel where the layout holds one. On desktop
 *   its Queue and Lyrics show the panel at that tab, or back at Now Playing when it already shows
 *   it, leaving the page as it is.
 * - The avatar leading the phone's top bar opens Settings.
 * - The player's tabs switch to that tab's sheet.
 * - On the web, the mini-player's and Now Playing's transport (play and pause, previous and next,
 *   skip back and forward, seek, shuffle, repeat, speed and the sleep timer) is the player's, which
 *   holds what is loaded, and so is what the queue's rows and controls do: playing an entry, clearing,
 *   removing and reordering. Android has no player to give them until M5.player.
 */
import type { Nav, NavPage } from './nav.js';
import type { PageTree } from './page.js';
import type { Chrome } from './shell.js';

export type ShellAction =
  /** Back to the opener, or else to `home`'s page, the destination the page lights. */
  | { kind: 'close'; home: string }
  /** The destination the handler is given, by its key, on its own stack. */
  | { kind: 'destination' }
  /** The destination whose stack holds the page, its opener's; `fallback` with nothing under it. */
  | { kind: 'lit'; fallback: string }
  /** The page `page`, pushed over this one. */
  | { kind: 'open'; page: string }
  /** The player sheet of the tab the handler is given. */
  | { kind: 'tab' }
  /** The player panel at `tab`, or at Now Playing when it shows `tab` already; the page stays. */
  | { kind: 'panel'; tab: 'queue' | 'lyrics' }
  /** The rail collapsed or expanded, from `expanded`, the width's own default, until toggled. */
  | { kind: 'rail'; expanded: boolean }
  /** The player's own handler of the same name, for what is loaded. */
  | { kind: 'player' }
  /** What the player does of the same name to this device's queues, whether or not it plays. */
  | { kind: 'queue' };

/** The transport's handler props, the same on the mini-player and Now Playing, that the player does. */
export const TRANSPORT = [
  'onTogglePlay',
  'onPrev',
  'onNext',
  'onSkipBack',
  'onSkipForward',
  'onSeek',
  'onShuffle',
  'onRepeat',
  'onSpeed',
  'onSleep',
] as const;

/** The queue page's handler props that the player does. */
export const QUEUE_ACTIONS = [
  'onPlay',
  'onClear',
  'onRemove',
  'onRemoveSelected',
  'onReorder',
] as const;

/** The shell's handlers on a page's shell elements, each element's handler props to their actions. */
export type ShellHandlers = Map<PageTree, Record<string, ShellAction>>;

function find(tree: PageTree | undefined, component: string): PageTree | undefined {
  if (tree === undefined) return undefined;
  if (tree.kind === 'element' && tree.component === component) return tree;
  if (!('children' in tree)) return undefined;
  for (const child of tree.children) {
    const found = find(child, component);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * What closing `page` does, from its close control, its player's, or Android's back: nothing on a
 * page that does not close.
 */
export function closeAction(nav: Nav, page: NavPage): ShellAction | undefined {
  if (page.close === 'none') return undefined;
  return { kind: 'close', home: page.lights ?? nav.destinations[0]!.id };
}

/**
 * The handlers of `page`'s shell: its `chrome` at one layout for a screen, or the `player` a
 * sheet's page is drawn in. `platform` leaves out a page it does not have to open.
 */
export function shellHandlers(
  nav: Nav,
  page: NavPage,
  shell: { chrome?: Chrome; player?: PageTree },
  platform: 'web' | 'android' = 'web',
): ShellHandlers {
  const handlers: ShellHandlers = new Map();
  const on = (tree: PageTree | undefined, prop: string, action: ShellAction) => {
    if (tree !== undefined) handlers.set(tree, { ...handlers.get(tree), [prop]: action });
  };
  const has = (id: string) => nav.pages.some((p) => p.id === id && p.platforms.includes(platform));
  /** The transport of `tree`, on the web, which has a player. */
  const transport = (tree: PageTree | undefined) => {
    if (platform !== 'web') return;
    for (const prop of TRANSPORT) on(tree, prop, { kind: 'player' });
  };
  const close = closeAction(nav, page);
  if (shell.player !== undefined) {
    if (close !== undefined) on(shell.player, 'onClose', close);
    on(shell.player, 'onTabChange', { kind: 'tab' });
    transport(find(shell.player, 'NowPlayingPage'));
    if (platform === 'web') {
      for (const prop of QUEUE_ACTIONS) {
        on(find(shell.player, 'QueuePage'), prop, { kind: 'queue' });
      }
    }
  }
  const parts = shell.chrome;
  if (parts !== undefined) {
    if (close !== undefined) on(parts.leading, 'onClick', close);
    const bar = find(parts.player, 'BottomNav');
    on(bar, 'onChange', { kind: 'destination' });
    on(parts.rail, 'onChange', { kind: 'destination' });
    // A page no stack keeps (a link to nothing) lights the destination in use, even where its own
    // literal lights none, as on the phone's bottom bar.
    const unkept = page.route === '*';
    for (const item of [bar, parts.rail]) {
      const active = item?.kind === 'element' ? item.props['active'] : undefined;
      const fallback = active?.kind === 'literal' ? active.value : undefined;
      if (typeof fallback !== 'string') continue;
      if (nav.destinations.some((d) => d.id === fallback) || (unkept && fallback === ''))
        on(item, 'active', { kind: 'lit', fallback });
    }
    const rail = parts.rail?.kind === 'element' ? parts.rail.props : {};
    if (rail['toggle']?.kind === 'literal' && rail['toggle'].value === true) {
      const expanded = rail['expanded'];
      on(parts.rail, 'onToggleExpanded', {
        kind: 'rail',
        expanded: expanded?.kind === 'literal' ? expanded.value === true : true,
      });
    }
    const mini = find(parts.player, 'MiniPlayer');
    if (has('nowPlaying')) on(mini, 'onOpen', { kind: 'open', page: 'nowPlaying' });
    if (parts.platform === 'desktop') {
      if (has('queue')) on(mini, 'onToggleQueue', { kind: 'panel', tab: 'queue' });
      if (has('lyrics')) on(mini, 'onToggleLyrics', { kind: 'panel', tab: 'lyrics' });
    }
    transport(mini);
    if (has('settings'))
      on(find(parts.leading, 'AccountButton'), 'onClick', { kind: 'open', page: 'settings' });
    on(parts.sheet, 'onTabChange', { kind: 'tab' });
  }
  return handlers;
}
