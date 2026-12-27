import { describe, expect, it } from 'vitest';
import { parseNav } from './nav.js';
import { parsePage } from './page.js';
import { generateWebPage, type WebShell } from './page-web.js';

const nav = parseNav({
  destinations: [{ id: 'books', label: 'Books', icon: 'book_2' }],
  layouts: [
    { minWidth: 0, nav: 'bottomBar', order: ['books'] },
    { minWidth: 600, nav: 'iconRail', order: ['books'] },
  ],
  back: { close: 'opener', stacks: 'perDestination', android: 'close', web: 'previousView' },
  pages: ['books', 'book', 'settings'].map((id) => ({
    id,
    route: `/${id}`,
    lights: id === 'settings' ? null : 'books',
    close: id === 'books' ? 'none' : 'opener',
    presentation: 'screen',
    title: id[0]!.toUpperCase() + id.slice(1),
    sources: { sonora: ['none'], spotify: [] },
    structure: { purpose: 'P.', sections: [{ name: 'S', holds: 'H.' }], empty: 'E.', links: [] },
  })),
});
const shellOf = (id: string): WebShell => ({
  nav,
  shell: {
    account: { label: 'Account' },
    playing: {
      title: 'Tidal Lines',
      artist: 'Halcyon Bloom',
      variant: 'music',
      favourite: false,
      progress: 0.5,
      duration: 214,
      sleep: 'Off',
    },
    railFoot: [{ page: 'settings', icon: 'settings' }],
  },
  page: nav.pages.find((p) => p.id === id)!,
});

const source = `export default function Book({ data }) {
  return (
    <DetailPage kindLabel="Book" overlay count={2}>
      <MediaHeader title={data.title} />
      <Each of={data.chapters} as="chapter">
        <EpisodeRow title={chapter.title}>{chapter.title}</EpisodeRow>
      </Each>
      <When state="full"><Button>Play "it"</Button></When>
    </DetailPage>
  );
}
`;
const out = generateWebPage(
  parsePage(source, 'book'),
  'book',
  { title: 'Wind and Truth', chapters: [{ title: 'Prologue' }] },
  { platformed: new Set(['MediaHeader', 'Button', 'BackLayer', 'MiniPlayer']) },
  shellOf('book'),
);

const form = `export default function Settings({ data }) {
  return (
    <PageBody>
      <FieldRow label="Server" value={data.server} />
      <Switch checked onChange="kept" />
      <Chip label="All" />
    </PageBody>
  );
}
`;
const formOut = generateWebPage(
  parsePage(form, 'settings'),
  'settings',
  { server: 'https://media.example.org' },
  { platformed: new Set() },
  shellOf('settings'),
);

const home = `export default function Books({ data }) {
  return (
    <BackdropShell back={<BackLayer controls={<ButtonGroup items={data.filters} value="All" />} />} subheader={<FrontLayerHeader spy />}>
      <PageBody />
    </BackdropShell>
  );
}
`;
const homeOut = generateWebPage(
  parsePage(home, 'books'),
  'books',
  { filters: ['All'] },
  {
    platformed: new Set(['BackLayer', 'PageBody', 'MiniPlayer']),
  },
  shellOf('books'),
);

const grid = `export default function Books({ data }) {
  return (
    <Each of={data.library} as="item">
      <MediaCard title={item.title} tone={item.tone} size="sm" />
    </Each>
  );
}
`;
const gridOut = generateWebPage(
  parsePage(grid, 'books'),
  'books',
  { library: [{ title: 'Tidal Lines', tone: 'progress' }] },
  {
    platformed: new Set(),
    choices: new Map([
      [
        'MediaCard',
        new Map([
          ['tone', { words: ['progress', 'request', 'error'], nullable: true }],
          ['size', { words: ['md', 'sm'], nullable: false }],
        ]),
      ],
    ]),
  },
  shellOf('books'),
);

describe('a generated web page', () => {
  it('reads a bound value for a prop that takes one of a set of words as that prop’s type', () => {
    expect(gridOut).toContain("import type { ComponentProps } from 'react';");
    expect(gridOut).toContain(
      '<MediaCard title={item.title} tone={item.tone as Exclude<ComponentProps<typeof MediaCard>[\'tone\'], undefined>} size="sm" />',
    );
    expect(out).not.toContain('ComponentProps');
  });

  it('imports each Sonora component it and its shell use from the web UI package, once', () => {
    expect(out).toContain(
      "import { BackLayer, BottomNav, Button, DetailPage, EpisodeRow, IconButton, MediaHeader, MiniPlayer, NavRail } from '../ui/index.js';",
    );
  });

  it('takes its data and state, with the placeholder and full as defaults, at the layout the width calls for', () => {
    expect(out).toContain('const placeholder = {\n  "title": "Wind and Truth",');
    expect(out).toContain(
      "export default function Book({ data = placeholder, state = 'full' }: BookProps) {",
    );
    expect(out).toContain('  const platform = PLATFORM[useLayout()];');
  });

  it('[M0.canvas/c] draws only its front layer’s content, the one shell around every page drawing the rest', () => {
    for (const page of [out, homeOut, formOut, gridOut]) {
      expect(page).not.toContain('BackdropShell');
      const body = page.slice(page.indexOf('export default function'));
      expect(body).not.toMatch(/<(NavRail|BottomNav|MiniPlayer|BackLayer)\b/);
    }
    expect(homeOut).toContain('    <PageBody platform={platform} />');
  });

  it('[M0.canvas/c] hands the shell its frame: its parts by layout, its back-layer controls and its subheader', () => {
    expect(homeOut).toContain(
      "import { PLATFORM, useLayout, type Chrome, type LayoutId, type PageFrame } from '../nav/platform';",
    );
    expect(homeOut).toContain(
      'export const frame: PageFrame<BooksData> = {\n  placeholder,\n  chrome: CHROME,\n',
    );
    expect(homeOut).toContain(
      [
        '  back: (data, { platform, leading }) => (',
        '    <BackLayer',
        '      title="Books"',
        '      leading={leading}',
        '      controls={<ButtonGroup items={data.filters} value="All" />}',
        '      platform={platform}',
        '    />',
        '  ),',
      ].join('\n'),
    );
    expect(homeOut).toContain('  subheader: () => <FrontLayerHeader spy={true} />,');
    expect(out).not.toContain('subheader:');
  });

  it('holds the shell’s parts for every layout: the avatar and bottom bar on the phone, the rail wider', () => {
    expect(homeOut).toContain(
      "  w0: (go, playing) => ({\n    appBar: false,\n    leading: (\n      <AccountButton label={shell.account.label} onClick={() => go.open('/settings')} />",
    );
    expect(homeOut).toContain(
      "<BottomNav items={shell.nav.w0} active={go.lit('books')} onChange={(key) => go.destination(key)} />",
    );
    expect(homeOut).toContain(
      "<NavRail items={shell.nav.w600} footerItems={shell.footer} active={go.lit('books')} expanded={go.rail(false)} toggle={true} onChange={(key) => go.destination(key)} onToggleExpanded={() => go.toggleRail(false)} />",
    );
    expect(homeOut).toContain(
      '<MiniPlayer title={playing.title} artist={playing.artist} playing={playing.playing} progress={playing.progress} duration={playing.duration} variant={playing.variant} sleep={playing.sleep} platform="desktop" onTogglePlay={playing.onTogglePlay} onPrev={playing.onPrev} onNext={playing.onNext} onSkipBack={playing.onSkipBack} onSkipForward={playing.onSkipForward} onSeek={playing.onSeek} onShuffle={playing.onShuffle} onRepeat={playing.onRepeat} speed={playing.speed} onSpeed={playing.onSpeed} onSleep={playing.onSleep} />',
    );
    expect(homeOut).toContain('const shell = {\n  "account": {');
  });

  it('writes literal props as literals and bindings as data paths', () => {
    expect(out).toContain('<DetailPage kindLabel="Book" overlay={true} count={2}>');
    expect(out).toContain('<MediaHeader title={data.title} platform={platform} />');
  });

  it('passes the platform only to components that take one', () => {
    expect(out).toContain('<EpisodeRow title={chapter.title}>');
  });

  it('turns Each into a keyed map and When into a state check', () => {
    expect(out).toContain('{data.chapters.map((chapter, i) => (');
    expect(out).toContain('<Fragment key={i}>');
    expect(out).toContain("{state === 'full' && (");
  });

  it('escapes text children', () => {
    expect(out).toContain('{"Play \\"it\\""}');
  });

  it('[M0.states/c] leaves a field that shows a value unbound, so it draws disabled rather than seeming to work', () => {
    expect(formOut).toContain('<FieldRow label="Server" value={data.server} />');
    expect(formOut).not.toContain('ignore');
  });

  it('leaves a handler the page gives, and components showing no value, alone', () => {
    expect(formOut).toContain('<Switch checked={true} onChange="kept" />');
    expect(formOut).toContain('<Chip label="All" />');
    expect(out).not.toContain('ignore');
  });
});

describe("the shell's controls on a web page", () => {
  it('[M0.canvas] wires them to the shell’s navigation, which the shell hands its parts', () => {
    expect(out).toContain("import type { ShellNav } from '../../shell-nav';");
    expect(out).toContain(
      'const CHROME: Record<LayoutId, (go: ShellNav, playing: Playing | null) => Chrome> = {',
    );
    expect(out).toContain('  chrome: CHROME,');
  });

  it('[M0.canvas] closes a page to its opener, or else to the home of the destination it lights', () => {
    expect(out).toContain(
      '<IconButton icon="close" label="Close" onClick={() => go.close(\'books\')} />',
    );
  });

  it("[M0.canvas] gives a destination's home no close control, the account avatar leading it", () => {
    expect(homeOut).not.toContain('go.close');
  });

  it('opens Settings from the account avatar on the phone', () => {
    expect(homeOut).toMatch(/<AccountButton [^>]*onClick=\{\(\) => go.open\('\/settings'\)\} \/>/);
  });

  const withPlayer = parseNav({
    ...nav,
    pages: [
      ...nav.pages,
      ...[
        ['nowPlaying', '/playing'],
        ['queue', '/playing/queue'],
        ['lyrics', '/playing/lyrics'],
      ].map(([id, route]) => ({
        ...nav.pages[1]!,
        id,
        route,
        params: {},
        lights: null,
        close: 'sheet',
        presentation: 'sheet',
      })),
    ],
  });
  const inPlayer = (id: string): WebShell => ({
    ...shellOf('book'),
    nav: withPlayer,
    shell: { ...shellOf('book').shell, sheetOver: 'books' },
    page: withPlayer.pages.find((p) => p.id === id)!,
  });
  const components = { platformed: new Set<string>() };

  it('[M0.canvas] opens Now Playing from the mini-player', () => {
    const book = generateWebPage(
      parsePage(source, 'book'),
      'book',
      {},
      components,
      inPlayer('book'),
    );
    expect(book).toMatch(/<MiniPlayer [^>]*onOpen=\{\(\) => go.open\('\/playing'\)\}/);
  });

  it("shows the player panel at the desktop mini-player's Queue or Lyrics, tinting the one it shows", () => {
    const book = generateWebPage(
      parsePage(source, 'book'),
      'book',
      {},
      components,
      inPlayer('book'),
    );
    const [phone, desktop] = book.split('\n').filter((line) => line.includes('<MiniPlayer '));
    expect(desktop).toContain(
      "queueOpen={go.panel() === 'queue'} onToggleQueue={() => go.togglePanel('queue')}",
    );
    expect(desktop).toContain(
      "lyricsOpen={go.panel() === 'lyrics'} onToggleLyrics={() => go.togglePanel('lyrics')}",
    );
    expect(phone).not.toContain('onToggleQueue');
    expect(phone).not.toContain('onToggleLyrics');
  });

  const queuePage = () =>
    generateWebPage(
      parsePage(
        'export default function Queue() {\n  return <QueuePage heading={null} />;\n}\n',
        'queue',
      ),
      'queue',
      {},
      components,
      inPlayer('queue'),
    );

  it('draws a player sheet at desktop density where it is the panel the mini-player showed', () => {
    const queue = queuePage();
    expect(queue).toContain("import { InPanel } from '../../shell-nav';");
    expect(queue).toContain('  const inPanel = useContext(InPanel);');
    expect(queue).toContain(
      "  const platform: Platform = inPanel || PANEL[useLayout()] ? 'desktop' : 'mobile';",
    );
  });

  it("[M0.canvas/c] draws a player sheet as its tab's content alone, inside the shell's one player, so a tab switch keeps the sheet", () => {
    const queue = queuePage();
    expect(queue).toContain("import { PANEL, useLayout, type Platform } from '../nav/platform';");
    expect(queue).not.toContain("from './Books'");
    expect(queue).toContain('\n  return (\n    <QueuePage ');
    expect(queue).not.toContain('<NowPlaying');
    expect(queue).not.toContain('useShellNav');
    expect(queue).not.toContain('onClose');
  });

  it("[M1.queue/e] draws the queue page whatever is loaded, its controls the player's", () => {
    const queue = queuePage();
    expect(queue).toContain("import { useQueued } from '../../player';");
    expect(queue).toContain('  const queued = useQueued();\n  return (');
    expect(queue).toContain('onPlay={queued.onPlay} onClear={queued.onClear}');
    expect(queue).not.toContain('usePlaying');
  });

  it("[M0.canvas/c] leaves the side panel to the shell's one player: a page's parts only say whether its layout opens it", () => {
    const wide = parseNav({
      ...withPlayer,
      layouts: [
        { minWidth: 0, nav: 'bottomBar', order: ['books'] },
        {
          minWidth: 1240,
          nav: 'labelledRail',
          order: ['books'],
          sidePanel: 'nowPlaying',
          sidePanelOpens: 'always',
          sidePanelSits: 'beside',
        },
      ],
    });
    const book = generateWebPage(parsePage(source, 'book'), 'book', {}, components, {
      ...inPlayer('book'),
      nav: wide,
      page: wide.pages.find((p) => p.id === 'book')!,
    });
    const w1240 = book.slice(book.indexOf('  w1240: '));
    expect(w1240).toContain('    sheetOpen: playing !== null,');
    expect(book).not.toContain('    sheet: (');
    expect(book).not.toContain('<NowPlaying');
  });

  it('[M0.canvas] opens each destination as it was left from the bottom bar and the rail', () => {
    expect(out).toContain(
      "<BottomNav items={shell.nav.w0} active={go.lit('books')} onChange={(key) => go.destination(key)} />",
    );
    expect(out).toMatch(/<NavRail [^>]*onChange=\{\(key\) => go.destination\(key\)\}/);
  });

  it("[M0.canvas] has the shell hold the rail's collapse, so it stays so from page to page", () => {
    const rails = [...out.matchAll(/<NavRail [^\n]*\/>/g)].map((m) => m[0]);
    expect(rails.length).toBeGreaterThan(0);
    for (const rail of rails) {
      const given = /expanded=\{go\.rail\((true|false)\)\}/.exec(rail)?.[1];
      expect(given, rail).toBeDefined();
      expect(rail).toContain(`onToggleExpanded={() => go.toggleRail(${given})}`);
      expect(rail).not.toMatch(/expanded=\{(true|false)\}/);
    }
  });
});

describe('a page requesting an item, on the web', () => {
  const requesting = generateWebPage(
    parsePage(
      `export default function Book({ data }) {
  return <Each of={data.books} as="b"><MediaCard title={b.title} onRequest={<Request ref={b.ref} />} /></Each>;
}
`,
      'book',
    ),
    'book',
    { books: [{ title: 'Wind and Truth', ref: 'wind-and-truth' }] },
    { platformed: new Set() },
    shellOf('book'),
  );

  it('[M3.books] binds a request to what the page is given, which gives none while nothing can take it', () => {
    expect(requesting).toContain('<MediaCard title={b.title} onRequest={askFor(b.ref)} />');
    expect(requesting).toContain("import { useRequest } from '../../request';");
    expect(requesting).toContain('const askFor = useRequest();');
    expect(requesting).not.toContain('ignore');
    expect(requesting).not.toContain('useNavigate');
  });
});

describe('[M1.shell] a page playing an item, on the web', () => {
  const playing = generateWebPage(
    parsePage(
      `export default function Book({ data }) {
  return (
    <PageBody>
      <MediaHeader onPlay={<Play ref={data.ref} queue="spoken" />} onPlayNext={<Play ref={data.ref} queue="spoken" next />} onPlayLast={<Play ref={data.ref} queue="music" source />} />
      <Each of={data.books} as="b"><MediaCard title={b.title} onClick={<Play ref={b.ref} queue="spoken" />} /></Each>
    </PageBody>
  );
}
`,
      'book',
    ),
    'book',
    { ref: 'the-salt-road', books: [{ title: 'Wind and Truth', ref: 'wind-and-truth' }] },
    { platformed: new Set() },
    shellOf('book'),
  );

  it("plays the item its ref binds through the web's player, on the queue it names", () => {
    expect(playing).toContain("import { usePlay, type Playing } from '../../player';");
    expect(playing).toContain('  const play = usePlay();');
    expect(playing).toContain(
      "<MediaCard title={b.title} onClick={play(b.ref, 'spoken', 'now')} />",
    );
  });

  it('plays it next, or a list on its own, as the Play says', () => {
    expect(playing).toContain("onPlay={play(data.ref, 'spoken', 'now')}");
    expect(playing).toContain("onPlayNext={play(data.ref, 'spoken', 'next')}");
    expect(playing).toContain("onPlayLast={play(data.ref, 'music', 'source')}");
  });

  it('refuses a Play in the back layer or subheader, which the shell draws outside the page', () => {
    const backed = `export default function Book({ data }) {
  return (
    <BackdropShell back={<BackLayer controls={<IconButton icon="play_arrow" onClick={<Play ref={data.ref} queue="spoken" />} />} />}>
      <PageBody />
    </BackdropShell>
  );
}
`;
    expect(() =>
      generateWebPage(
        parsePage(backed, 'book'),
        'book',
        { ref: 'r' },
        { platformed: new Set() },
        shellOf('book'),
      ),
    ).toThrow(/back layer and subheader .* play/);
  });
});

describe('[M1.shell] what is loaded, on a web page', () => {
  it("draws the mini-player from the web's player, only once something is loaded", () => {
    expect(out).toContain("import type { Playing } from '../../player';");
    expect(out).toContain('  w0: (go, playing) => ({');
    expect(out).toContain(
      '        {playing !== null && (\n          <MiniPlayer title={playing.title}',
    );
    expect(out).toContain('  w600: (go, playing) => ({');
    expect(out).toContain(
      '    player: playing === null ? undefined : (\n      <MiniPlayer title={playing.title}',
    );
    expect(out).not.toContain('shell.playing');
  });

  it('plays and pauses, skips, seeks and sets the speed and sleep timer through the player', () => {
    for (const line of out.split('\n').filter((l) => l.includes('<MiniPlayer '))) {
      expect(line).toContain('playing={playing.playing}');
      expect(line).toContain('onTogglePlay={playing.onTogglePlay}');
      expect(line).toContain('onSeek={playing.onSeek}');
      expect(line).toContain('speed={playing.speed} onSpeed={playing.onSpeed}');
      expect(line).toContain('onSleep={playing.onSleep}');
    }
  });

  it("keeps what is loaded out of the page's own copy of shell.json", () => {
    const shell = out.slice(
      out.indexOf('const shell = '),
      out.indexOf('\n};\n', out.indexOf('const shell = ')),
    );
    expect(shell).not.toContain('"playing"');
    expect(shell).not.toContain('"transport"');
  });

  it('opens the side panel the layout always opens only once something is loaded', () => {
    const wide = parseNav({
      ...nav,
      layouts: [
        { minWidth: 0, nav: 'bottomBar', order: ['books'] },
        {
          minWidth: 1240,
          nav: 'labelledRail',
          order: ['books'],
          sidePanel: 'nowPlaying',
          sidePanelOpens: 'always',
          sidePanelSits: 'beside',
        },
      ],
    });
    const book = generateWebPage(
      parsePage(source, 'book'),
      'book',
      {},
      { platformed: new Set() },
      {
        ...shellOf('book'),
        nav: wide,
        page: wide.pages.find((p) => p.id === 'book')!,
      },
    );
    expect(book.slice(book.indexOf('  w1240: '))).toContain('    sheetOpen: playing !== null,');
    expect(book.slice(book.indexOf('  w0: '), book.indexOf('  w1240: '))).toContain(
      '    sheetOpen: false,',
    );
  });

  const sheetNav = parseNav({
    ...nav,
    pages: [
      ...nav.pages,
      {
        ...nav.pages[1]!,
        id: 'nowPlaying',
        route: '/playing',
        params: {},
        lights: null,
        close: 'sheet',
        presentation: 'sheet',
      },
    ],
  });
  const nowPlaying = generateWebPage(
    parsePage(
      `export default function NowPlaying() {
  return (
    <NowPlayingPage title={shell.playing.title} variant={shell.playing.variant} playing favourite={shell.playing.favourite}>
      <AboutCard title={shell.playing.about.title} />
    </NowPlayingPage>
  );
}
`,
      'nowPlaying',
    ),
    'nowPlaying',
    {},
    { platformed: new Set() },
    { ...shellOf('book'), nav: sheetNav, page: sheetNav.pages.find((p) => p.id === 'nowPlaying')! },
  );

  it("draws Now Playing from the web's player, and nothing while nothing is loaded", () => {
    expect(nowPlaying).toContain("import { usePlaying } from '../../player';");
    expect(nowPlaying).toContain(
      '  const playing = usePlaying();\n  if (playing === null) return null;',
    );
    expect(nowPlaying).toContain('<NowPlayingPage title={playing.title} variant={playing.variant}');
    expect(nowPlaying).toContain('<AboutCard title={playing.about.title} />');
    expect(nowPlaying).not.toContain('shell.playing');
  });

  it("gives Now Playing's transport to the player, its favourite to the item that binds it", () => {
    expect(nowPlaying).toContain('playing={playing.playing}');
    expect(nowPlaying).toContain('onTogglePlay={playing.onTogglePlay}');
    expect(nowPlaying).toContain('speed={playing.speed} onSpeed={playing.onSpeed}');
    expect(nowPlaying).not.toContain('onFavourite');
    expect(nowPlaying).not.toContain('useShellNav');
  });

  it('refuses a back layer or subheader showing what is loaded, which the shell draws outside the page', () => {
    const backed = `export default function Books({ data }) {
  return (
    <BackdropShell subheader={<FrontLayerHeader title={shell.playing.title} />}>
      <PageBody />
    </BackdropShell>
  );
}
`;
    expect(() =>
      generateWebPage(
        parsePage(backed, 'books'),
        'books',
        {},
        { platformed: new Set() },
        shellOf('books'),
      ),
    ).toThrow(/back layer and subheader .* what is loaded/);
  });
});

describe('a page starting sign-in, on the web', () => {
  const signingIn = generateWebPage(
    parsePage(
      `export default function Book({ data }) {
  return <Button variant="primary" onClick={<SignIn />}>Sign in</Button>;
}
`,
      'book',
    ),
    'book',
    {},
    { platformed: new Set() },
    shellOf('book'),
  );

  it("[M0.sso/d] sends the browser to the server's web sign-in, coming back where the visitor was going", () => {
    const handler = /onClick=\{(\(\) => window\.location\.assign\(.*\))\}/.exec(signingIn)?.[1];
    expect(handler).toBeDefined();
    const visit = (search: string) => {
      let went = '';
      const window = { location: { search, assign: (to: string) => (went = to) } };
      (new Function('window', `(${handler!})()`) as (w: typeof window) => void)(window);
      return went;
    };
    expect(visit('?return_to=%2Fbooks%3Fsort%3Dnew')).toBe(
      '/api/auth/login?client=web&return_to=%2Fbooks%3Fsort%3Dnew',
    );
    expect(visit('?error=not_household&return_to=%2Fmusic')).toBe(
      '/api/auth/login?client=web&return_to=%2Fmusic',
    );
    expect(visit('')).toBe('/api/auth/login?client=web&return_to=%2F');
    expect(signingIn).not.toContain('useNavigate');
    expect(signingIn).not.toContain('ignore');
  });
});

describe('a page opening another, on the web', () => {
  const linking = generateWebPage(
    parsePage(
      `export default function Book({ data }) {
  return <Each of={data.books} as="b"><MediaCard title={b.title} onClick={<Open page="settings" />} /></Each>;
}
`,
      'book',
    ),
    'book',
    { books: [{ title: 'Wind and Truth' }] },
    { platformed: new Set() },
    shellOf('book'),
  );

  it("[M0.canvas] navigates to the page's route through the router, its parameters from the data", () => {
    expect(linking).toContain("import { useNavigate } from 'react-router';");
    expect(linking).toContain('  const navigate = useNavigate();');
    expect(linking).toContain("onClick={() => navigate('/settings')}");
    expect(out).not.toContain('useNavigate');
  });
});

describe('a page whose items name the page they open, on the web', () => {
  const linked = (id: string, links: string[]): WebShell => {
    const shell = shellOf(id);
    return { ...shell, page: { ...shell.page, structure: { ...shell.page.structure!, links } } };
  };
  const mixed = generateWebPage(
    parsePage(
      `export default function Book({ data }) {
  return <Each of={data.more} as="m"><MediaCard title={m.title} onClick={<Open page={m.page} ref={m.ref} />} /></Each>;
}
`,
      'book',
    ),
    'book',
    {
      more: [
        { title: 'Your books', page: 'books', ref: 'all' },
        { title: 'Another book', page: 'book', ref: 'another' },
      ],
    },
    { platformed: new Set() },
    linked('book', ['books']),
  );

  it("[M0.canvas] navigates each item to its own page's route, looked up among the pages it may open", () => {
    expect(mixed).toContain(
      'onClick={m.ref ? () => navigate(generatePath(routes[m.page]!, { ref: m.ref })) : undefined}',
    );
    expect(mixed).toMatch(
      /const routes: Record<string, string> = \{\s+"books": "\/books",\s+"book": "\/book"\s+\};/,
    );
    expect(mixed).not.toContain('"settings": "/settings"');
  });

  it('[M1.shell] opens nothing from a link whose ref is empty, so Sonora draws it as plain text', () => {
    expect(mixed).toMatch(/onClick=\{m\.ref \? \(\) => navigate\(.*\) : undefined\}/);
  });
});

describe('[M1.shell] what a page draws from its data alone, on the web', () => {
  const resuming = generateWebPage(
    parsePage(
      `export default function Book({ data }) {
  return (
    <PageBody>
      <MediaHeader progress={data.progress} playLabel="Resume" onPlay={<Play ref={data.ref} queue="spoken" />} />
      <MediaHeader playLabel="Resume" />
      <MediaHeader progress={data.progress} playLabel="Play all" />
    </PageBody>
  );
}
`,
      'book',
    ),
    'book',
    { ref: 'the-salt-road', progress: 0.4 },
    { platformed: new Set() },
    shellOf('book'),
  );

  it('offers Resume only on an item part way through, and Play on one not begun', () => {
    expect(resuming).toContain(
      "<MediaHeader progress={data.progress} playLabel={data.progress ? 'Resume' : 'Play'} onPlay=",
    );
    expect(resuming).toContain('<MediaHeader playLabel="Resume" />');
    expect(resuming).toContain('<MediaHeader progress={data.progress} playLabel="Play all" />');
  });

  const spied = generateWebPage(
    parsePage(
      `export default function Books({ data }) {
  return (
    <BackdropShell subheader={<FrontLayerHeader spy sections={data.sections} />}>
      <PageBody>
        <Section title="Jump back in">
          <Each of={data.picks} as="pick"><MediaCard title={pick.title} /></Each>
        </Section>
        <Section>
          <MediaCard title={data.feature} />
        </Section>
        <Section title="Not in the bar" last>
          <MediaCard title={data.feature} />
        </Section>
      </PageBody>
    </BackdropShell>
  );
}
`,
      'books',
    ),
    'books',
    { sections: ['Jump back in'], picks: [{ title: 'Wind and Truth' }], feature: 'A' },
    { platformed: new Set() },
    shellOf('books'),
  );

  const holding = (body: string, placeholder: unknown) =>
    generateWebPage(
      parsePage(
        `export default function Books({ data }) {
  return (
    <BackdropShell>
      <PageBody>
${body}
      </PageBody>
    </BackdropShell>
  );
}
`,
        'books',
      ),
      'books',
      placeholder,
      { platformed: new Set() },
      shellOf('books'),
    );

  it('draws a titled section of lists only while one of them holds something', () => {
    const out = holding(
      `<Section title="Two lists">
          <Each of={data.picks} as="pick"><MediaCard title={pick.title} /></Each>
          <Each of={data.more.rows} as="row"><MediaCard title={row.title} /></Each>
        </Section>`,
      { picks: [{ title: 'A' }], more: { rows: [{ title: 'B' }] } },
    );
    expect(out).toMatch(
      /\{\(data\.picks\.length > 0 \|\| data\.more\.rows\.length > 0\) && \(\n\s+<Section title="Two lists">/,
    );
  });

  it('counts an expander row as what a section holds, and draws it only with its words', () => {
    const out = holding(
      `<Section title="Outside">
          <Each of={data.picks} as="pick"><MediaCard title={pick.title} /></Each>
          <ExpanderRow label={data.more} />
        </Section>`,
      { picks: [{ title: 'A' }], more: '3 more' },
    );
    expect(out).toContain(`{(data.picks.length > 0 || data.more !== '') && (`);
    expect(out).toMatch(/\{data\.more !== '' && \(\n\s+<ExpanderRow label=\{data\.more\} \/>/);
  });

  it('always draws a section holding anything but lists, and one with no title', () => {
    const out = holding(
      `<Section title="Mixed">
          <MediaCard title={data.feature} />
          <Each of={data.picks} as="pick"><MediaCard title={pick.title} /></Each>
        </Section>
        <Section>
          <Each of={data.picks} as="pick"><MediaCard title={pick.title} /></Each>
        </Section>`,
      { picks: [{ title: 'A' }], feature: 'A' },
    );
    expect(out).not.toContain('length > 0');
  });

  it('asks both of a section the bar names: that the data names it, and that it holds something', () => {
    expect(spied).toMatch(
      /\{data\.sections\.includes\('Jump back in'\) && data\.picks\.length > 0 && \(\n\s+<Section title="Jump back in">/,
    );
  });

  it('draws a section its section bar can name only while the data names it there', () => {
    expect(spied).toMatch(/\n\s+<Section>\n/);
    expect(spied).toMatch(/\n\s+<Section title="Not in the bar" last=\{true\}>\n/);
    expect(spied.match(/sections\.includes/g)).toHaveLength(1);
  });
});

describe('[M2.search] a page holding the search query, on the web', () => {
  const field =
    '<SearchField value={data.query} onChange={<Query />} onSubmit={<Query />} autoFocus />';
  const inBody = generateWebPage(
    parsePage(
      `export default function Book({ data }) {
  return <PageBody>${field}</PageBody>;
}
`,
      'book',
    ),
    'book',
    { query: 'salt' },
    { platformed: new Set(['SearchField']) },
    shellOf('book'),
  );
  const inBack = generateWebPage(
    parsePage(
      `export default function Books({ data }) {
  return (
    <BackdropShell back={<BackLayer controls={${field}} />}>
      <PageBody />
    </BackdropShell>
  );
}
`,
      'books',
    ),
    'books',
    { query: 'salt' },
    { platformed: new Set(['SearchField', 'BackLayer', 'PageBody', 'MiniPlayer']) },
    shellOf('books'),
  );

  it("types into the query, and submits it, through the web's search draft", () => {
    expect(inBody).toContain("import { useQuery } from '../../query';");
    expect(inBody).toContain('  const query = useQuery();');
    expect(inBody).toContain(
      '<SearchField value={data.query} onChange={query.type} onSubmit={query.submit} autoFocus={true} platform={platform} />',
    );
    expect(out).not.toContain('useQuery');
  });

  it('draws a back layer holding the query as a component of its own, since the shell draws it outside the page', () => {
    expect(inBack).toContain("import { useQuery } from '../../query';");
    expect(inBack).toContain(
      'function BooksBack({ data, context: { platform, leading } }: { data: BooksData; context: FrameContext }) {',
    );
    expect(inBack).toContain(
      '  back: (data, context) => <BooksBack data={data} context={context} />,',
    );
    expect(inBack).toMatch(
      /function BooksBack[^\n]*\n {2}const query = useQuery\(\);\n {2}return \(\n {4}<BackLayer/,
    );
    expect(inBack).toContain('onChange={query.type} onSubmit={query.submit}');
    expect(inBack).toContain('type FrameContext');
    // The page itself holds no query: only its back layer does.
    expect(inBack.slice(inBack.indexOf('export default function'))).not.toContain('useQuery');
  });
});

describe("[M2.search] a page opening another with its route's query, on the web", () => {
  const searchNav = parseNav({
    ...JSON.parse(JSON.stringify(nav)),
    pages: [
      ...nav.pages.map((p) => ({ ...p, params: p.params })),
      { ...nav.pages[0]!, id: 'search', route: '/search?q', title: 'Search', close: 'none' },
    ],
  });
  const suggesting = generateWebPage(
    parsePage(
      `export default function Search({ data }) {
  return (
    <Each of={data.suggestions} as="s">
      <ResultRow title={s.title} onClick={<Open page="search" q={s.query} />} />
      <ResultRow title={s.title} onAction={<Open page="search" />} />
    </Each>
  );
}
`,
      'search',
    ),
    'search',
    { suggestions: [{ title: 'Salt Road', query: 'salt road' }] },
    { platformed: new Set() },
    { ...shellOf('books'), nav: searchNav, page: searchNav.pages.find((p) => p.id === 'search')! },
  );

  it('navigates to the route with the bound query, encoded as a search string', () => {
    const handler = /onClick=\{s\.query \? (\(\) => navigate\(.*\)) : undefined\}/.exec(
      suggesting,
    )?.[1];
    expect(handler).toBeDefined();
    let went = '';
    const run = new Function('navigate', 's', `(${handler!})()`) as (
      navigate: (to: string) => void,
      s: { query: string },
    ) => void;
    run((to) => (went = to), { query: 'salt & road' });
    expect(went).toBe('/search?q=salt+%26+road');
  });

  it('opens the route alone when no query is bound, and imports no generatePath without a path parameter', () => {
    expect(suggesting).toContain("onAction={() => navigate('/search')}");
    expect(suggesting).not.toContain('generatePath');
  });
});

describe('[M2.search] a page playing each item on the queue its data names, on the web', () => {
  const playing = generateWebPage(
    parsePage(
      `export default function Book({ data }) {
  return <Each of={data.items} as="item"><ResultRow title={item.title} onAction={<Play ref={item.ref} queue={item.queue} />} /></Each>;
}
`,
      'book',
    ),
    'book',
    { items: [{ title: 'Salt Road', ref: 'abs:salt', queue: 'music' }] },
    { platformed: new Set() },
    shellOf('book'),
  );

  it("plays each item on its own queue through the web's player", () => {
    expect(playing).toContain(
      "<ResultRow title={item.title} onAction={play(item.ref, item.queue as PlayQueue, 'now')} />",
    );
    expect(playing).toContain(
      "import { usePlay, type PlayQueue, type Playing } from '../../player';",
    );
  });
});

describe('[M2.lists] a menu whose verbs act on an item, on the web', () => {
  const out = generateWebPage(
    parsePage(
      `export default function Book({ data }) {
  return <PageBody><OverflowMenu items={data.menu} onSelect={<Choose ref={data.ref} />} /></PageBody>;
}
`,
      'book',
    ),
    'book',
    { ref: 'b1', menu: [{ key: 'rename', label: 'Rename' }] },
    { platformed: new Set(['OverflowMenu']) },
    shellOf('book'),
  );

  it("[M2.lists] hands the chosen verb to the page's own Choose, which gives none while nothing acts", () => {
    expect(out).toContain("import { useChoose } from '../../choose';");
    expect(out).toContain('  const choose = useChoose();');
    expect(out).toContain('onSelect={choose(data.ref)}');
  });
});
