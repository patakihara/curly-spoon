import { randomUUID } from 'node:crypto';
import type { CommandsAnswer, SessionView } from '@auralis/schema';
import { expect, type Page } from '@playwright/test';
import { type Recorded } from './recorded';

/**
 * The steps the shell's browser tests share: signing in through the stand-in sign-on, reading
 * what the server lists and says of an item, moving within the app, and watching the player's
 * audio elements and the system's media controls.
 */

export const keyOf = (ref: { source: string; id: string }) => `${ref.source}:${ref.id}`;

/** Spies on the system's media controls: each action given a handler, by name. */
const spyOnMediaSession = () => {
  const handled = new Set<string>();
  (window as unknown as { handled: Set<string> }).handled = handled;
  const set = MediaSession.prototype.setActionHandler;
  MediaSession.prototype.setActionHandler = function (action, handler) {
    if (handler === null) handled.delete(action);
    else handled.add(action);
    return set.call(this, action, handler);
  };
};

/**
 * Waits for the page's fonts, its icons' above all. Until the icon font loads, each icon is laid
 * out as its name in letters ("play_arrow"), so the buttons holding one are wider; when it arrives
 * they shrink and move. A click aimed before then lands where the button no longer is: a book's
 * Resume, aimed at 390 px wide, lands on the disabled Play next beside it, and nothing plays.
 */
export async function fontsLoaded(page: Page) {
  // The icon face is listed once the app's stylesheet is in, and the text faces with it.
  await page.waitForFunction(() =>
    [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Material Symbols Rounded'),
  );
  await page.evaluate(() =>
    Promise.all(
      ['20px "Material Symbols Rounded"', '16px Inter', '600 16px Archivo'].map((font) =>
        document.fonts.load(font),
      ),
    ),
  );
}

/**
 * Signs in through the household sign-on, from the page `path`, landing back on it laid out. These
 * tests read a library, and the recorded person has begun only one book, so each turns on the
 * setting that shows everyone's, as a person would, and opens the page again. A test of the
 * person's own library passes `{ everyone: false }`, and it stays off.
 */
export async function signIn(
  page: Page,
  origin: string,
  path: string,
  options: { everyone?: boolean } = {},
) {
  await page.addInitScript(spyOnMediaSession);
  await page.goto(`${origin}${path}`);
  await expect(page).toHaveURL(/\/sign-in\?/);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(`${origin}${path}`);
  if (options.everyone !== false) {
    const changed = await page.request.put(`${origin}/api/settings`, {
      headers: { origin },
      data: { showEveryonesLibrary: true },
    });
    expect(changed.status()).toBe(200);
    await page.reload();
  }
  await fontsLoaded(page);
}

/** Signs in at `origin` as another person, by `name`, or as the recorded one when null. */
export async function signInAs(page: Page, origin: string, name: string | null) {
  const login = await page.request.get(`${origin}/api/auth/login`, { maxRedirects: 0 });
  const authorize = new URL(login.headers().location!);
  if (name !== null) authorize.searchParams.set('login_hint', name);
  const back = await page.request.get(authorize.toString());
  expect(back.ok()).toBe(true);
}

/** The title the server gives `ref` in `medium`'s list. */
export async function titleIn(
  page: Page,
  origin: string,
  medium: string,
  ref: { source: string; id: string },
) {
  const listed = await page.request.get(`${origin}/api/library/${medium}`);
  const { items } = (await listed.json()) as {
    items: { ref: { source: string; id: string }; title: string }[];
  };
  return items.find((i) => keyOf(i.ref) === keyOf(ref))!.title;
}

export /** Every audio element the player made: its file, where it is, whether it plays, its rate. */
const audios = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('audio')].map((a) => ({
      src: a.src === '' ? '' : new URL(a.src).pathname,
      time: a.currentTime,
      paused: a.paused,
      rate: a.playbackRate,
    })),
  );

export /** How far the audio playing has played; 0 while none plays. */
const playedTo = async (page: Page) =>
  Math.max(0, ...(await audios(page)).filter((a) => !a.paused).map((a) => a.time));

export /** The audio plays, and goes on playing. */
async function advances(page: Page) {
  await expect.poll(() => playedTo(page), { timeout: 15_000 }).toBeGreaterThan(0.3);
  const from = await playedTo(page);
  await expect.poll(() => playedTo(page), { timeout: 10_000 }).toBeGreaterThan(from + 0.5);
}

/** The address of `ref`'s page under `path`, its ref's colon written as it is or escaped. */
export const pageOf = (path: string, ref: { source: string; id: string }) =>
  new RegExp(`${path}${ref.source}(?::|%3A)${ref.id}$`);

/** The recorded album's songs, in order, by the titles the server gives them. */
export async function songsIn(page: Page, recorded: Recorded) {
  const album = await page.request.get(`${recorded.origin}/api/items/${keyOf(recorded.album)}`);
  const { tracks } = (await album.json()) as { tracks: { title: string }[] };
  return tracks.map((t) => t.title);
}

/** The title the server gives the recorded show's playing episode. */
export async function episodeTitleIn(page: Page, recorded: Recorded) {
  const show = await page.request.get(`${recorded.origin}/api/items/${keyOf(recorded.show)}`);
  const { episodes } = (await show.json()) as {
    episodes: { ref: { source: string; id: string }; title: string }[];
  };
  return episodes.find((e) => keyOf(e.ref) === keyOf(recorded.episode))!.title;
}

/** How far through `ref` the server says you are, 0-1, or null when not begun. */
export async function progressOf(page: Page, origin: string, ref: { source: string; id: string }) {
  const item = await page.request.get(`${origin}/api/items/${keyOf(ref)}`);
  return ((await item.json()) as { progress: number | null }).progress;
}

/** The seek bar showing: Home seeks to the start, End to the end. */
export const seekBar = (page: Page) => page.getByRole('slider').locator('visible=true').first();

/** Opens `path` from inside the app, as a link does, keeping what plays. */
export const goWithin = (page: Page, path: string) =>
  page.evaluate((to) => {
    history.pushState({}, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, path);

/** What the system's media controls say plays. */
export const titlePlaying = (page: Page) =>
  page.evaluate(() => navigator.mediaSession.metadata?.title ?? null);

/** This device's session, as the server answers it. */
export async function sessionOf(page: Page, origin: string): Promise<SessionView> {
  const answer = await page.request.get(`${origin}/api/sessions/this`);
  expect(answer.status()).toBe(200);
  return (await answer.json()) as SessionView;
}

/** Tells this device's session `told`, made now. */
export async function tellSession(page: Page, origin: string, told: object) {
  const now = Date.now();
  const answer = await page.request.post(`${origin}/api/sessions/this/commands`, {
    headers: { origin },
    data: { sentAt: now, commands: [{ id: randomUUID(), at: now, ...told }] },
  });
  expect(answer.status(), await answer.text()).toBe(200);
  const { results } = (await answer.json()) as CommandsAnswer;
  expect(results.map(({ outcome }) => outcome)).toEqual(['applied']);
}
