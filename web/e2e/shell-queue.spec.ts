import { expect, test, type Page } from '@playwright/test';
import { type Recorded, serveRecorded } from './recorded';
import {
  advances,
  audios,
  fontsLoaded,
  goWithin,
  playedTo,
  sessionOf,
  signIn,
  signInAs,
  titlePlaying,
} from './shell-steps';

/**
 * The web shell playing from this device's session (M1.queue): what the queue page and the two
 * players do to it, and playing on with the server out of reach. The songs are the recorded
 * search's, each the 20 s synthesized Opus clip played through the server's real cache, so the
 * next one loads half way through the one playing. Its own server, so its sign-ins count against
 * their own rate limit.
 */

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

let recorded: Recorded;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  recorded = await serveRecorded({ nothingPlayed: true, music: 'answers' });
});
test.beforeEach(() => test.setTimeout(90_000));
test.afterAll(() => recorded?.stop());

const music = async (page: Page) => (await sessionOf(page, recorded.origin)).queues.music;
const nextIn = async (page: Page) => {
  const { user, context } = await music(page);
  return [...user, ...(context?.items ?? [])].map(({ title }) => title);
};
const currentIn = async (page: Page) => (await music(page)).current?.title;
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).locator('visible=true').first();
/** The queue page's row of the entry `title` names. */
const row = (page: Page, title: string) =>
  page
    .locator('[role="button"][draggable]')
    .filter({ has: page.getByText(title, { exact: true }) })
    .first();

/** Takes the entry `title` names out of the queue, in the queue page's edit mode. */
const takeOut = async (page: Page, title: string) => {
  await button(page, 'Edit queue').click();
  await row(page, title).getByRole('button', { name: 'Remove from queue' }).click();
  await expect(row(page, title)).toHaveCount(0);
  await button(page, 'Done editing queue').click();
};

/** Plays the first of the recorded search's songs and puts the next four after it, in order. */
async function playFive(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await signIn(page, recorded.origin, '/search?q=never', { everyone: false });
  await fontsLoaded(page);
  const answer = await page.request.get(`${recorded.origin}/api/search?q=never`);
  const { songs } = (await answer.json()) as { songs: { title: string }[] };
  // Two of them go by one title, which would name two rows.
  const titles = [...new Set(songs.map((song) => song.title))].slice(0, 5);
  /** A song's row in Search: its root, around its title's line and its text column. */
  const found = (title: string) =>
    page.getByText(title, { exact: true }).first().locator('xpath=ancestor::div[3]');
  await found(titles[0]!).scrollIntoViewIfNeeded();
  await found(titles[0]!).locator('.rr-art').hover();
  await found(titles[0]!).getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => titlePlaying(page)).toBe(titles[0]);
  await advances(page);
  for (const title of titles.slice(1).reverse()) {
    await found(title).getByRole('button', { name: 'Play next' }).click();
    await expect.poll(async () => (await nextIn(page))[0]).toBe(title);
  }
  expect(await nextIn(page)).toEqual(titles.slice(1));
  // The queue's titles are then nowhere else on the page.
  await goWithin(page, '/music');
  return titles;
}

/** Moves the song playing to `seconds` before its end. */
const nearTheEnd = (page: Page, seconds: number) =>
  page.evaluate((left) => {
    const audio = [...document.querySelectorAll('audio')].find((a) => !a.paused);
    if (audio !== undefined) audio.currentTime = audio.duration - left;
  }, seconds);

/** Waits until the next song is loaded whole beside the one playing. */
const nextLoaded = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(() =>
          [...document.querySelectorAll('audio')].some(
            (a) => a.paused && a.buffered.length > 0 && a.buffered.end(0) >= Math.floor(a.duration),
          ),
        ),
      { timeout: 8_000, intervals: [100] },
    )
    .toBe(true);

test.describe('[M1.queue/e] the queue the shell plays from', () => {
  test('plays an entry tapped, those before it skipped, then on by itself to the next', async ({
    page,
  }) => {
    const songs = await playFive(page, DESKTOP);
    await button(page, 'Queue').click();
    await row(page, songs[2]!).click();
    await expect.poll(() => titlePlaying(page)).toBe(songs[2]);
    await advances(page);
    await expect.poll(() => currentIn(page)).toBe(songs[2]);
    expect((await music(page)).played.map((p) => [p.title, p.skipped === true])).toEqual([
      [songs[0], false],
      [songs[1], true],
    ]);
    // Both are rows of what played; nothing on a row says which was skipped.
    await expect(page.getByText('Played', { exact: true })).toBeVisible();
    await expect(row(page, songs[0]!)).toBeVisible();
    await expect(row(page, songs[1]!)).toBeVisible();

    await nearTheEnd(page, 5);
    await nextLoaded(page);
    await expect.poll(() => titlePlaying(page), { timeout: 15_000 }).toBe(songs[3]);
    await advances(page);
    await expect.poll(() => currentIn(page)).toBe(songs[3]);
    expect(await nextIn(page)).toEqual(songs.slice(4));
  });

  for (const [name, viewport] of [
    ["the desktop's player bar", DESKTOP],
    ["the phone's Now Playing", PHONE],
  ] as const) {
    test(`shuffles what plays next, and repeats the queue, then one song, from ${name}`, async ({
      page,
    }) => {
      const songs = await playFive(page, viewport);
      if (viewport === PHONE) {
        await page.getByRole('button', { name: /^Open player, / }).click();
        await expect(page).toHaveURL(`${recorded.origin}/playing`);
      }
      const session = () => sessionOf(page, recorded.origin);
      await button(page, 'Shuffle').click();
      await expect.poll(async () => (await session()).shuffle).toBe(true);
      const order = await nextIn(page);
      expect([...order].sort()).toEqual(songs.slice(1).sort());
      // What plays goes on, and then the first of that order.
      expect(await titlePlaying(page)).toBe(songs[0]);
      await nearTheEnd(page, 5);
      await expect.poll(() => titlePlaying(page), { timeout: 15_000 }).toBe(order[0]);

      await button(page, 'Repeat').click();
      await expect.poll(async () => (await session()).repeat).toBe('queue');
      expect((await session()).upcoming.at(-1)?.title).toBe(order[0]);
      await button(page, 'Repeat').click();
      await expect.poll(async () => (await session()).repeat).toBe('one');
      await advances(page);
      await nearTheEnd(page, 1);
      await expect
        .poll(() => playedTo(page), { timeout: 10_000, intervals: [100] })
        .toBeGreaterThan(18.5);
      await expect
        .poll(() => playedTo(page), { timeout: 10_000, intervals: [100] })
        .toBeLessThan(10);
      await advances(page);
      expect(await titlePlaying(page)).toBe(order[0]);
      expect(await currentIn(page)).toBe(order[0]);
      await button(page, 'Repeat').click();
      await expect.poll(async () => (await session()).repeat).toBe('off');
      await button(page, 'Shuffle').click();
      await expect.poll(async () => (await session()).shuffle).toBe(false);
    });
  }

  test('removes, reorders and clears what plays next, what plays going on', async ({ page }) => {
    const songs = await playFive(page, DESKTOP);
    await button(page, 'Queue').click();
    await button(page, 'Edit queue').click();
    await row(page, songs[1]!).getByRole('button', { name: 'Remove from queue' }).click();
    await expect.poll(() => nextIn(page)).toEqual(songs.slice(2));
    await expect(row(page, songs[1]!)).toHaveCount(0);
    await row(page, songs[4]!).dragTo(row(page, songs[2]!));
    await expect.poll(() => nextIn(page)).toEqual([songs[4], songs[2], songs[3]]);
    await row(page, songs[2]!).dragTo(row(page, songs[3]!));
    await expect.poll(() => nextIn(page)).toEqual([songs[4], songs[3], songs[2]]);
    await row(page, songs[4]!).getByRole('button', { name: 'Select' }).click();
    await button(page, 'Remove').click();
    await expect.poll(() => nextIn(page)).toEqual([songs[3], songs[2]]);
    await button(page, 'Done editing queue').click();
    await button(page, 'Clear queue').click();
    await expect.poll(() => nextIn(page)).toEqual([]);
    expect(await titlePlaying(page)).toBe(songs[0]);
    await advances(page);
  });
});

test.describe('[M1.queue/e] the shell with the server out of reach', () => {
  test('plays on to the song already loaded, stops where no more is, and tells the server when it is back', async ({
    page,
    context,
  }) => {
    const songs = await playFive(page, DESKTOP);
    await button(page, 'Queue').click();
    await nearTheEnd(page, 6);
    await nextLoaded(page);
    await context.setOffline(true);
    await expect.poll(() => titlePlaying(page), { timeout: 15_000 }).toBe(songs[1]);
    await advances(page);
    // The list it holds can still be changed.
    await button(page, 'Edit queue').click();
    await row(page, songs[2]!).getByRole('button', { name: 'Remove from queue' }).click();
    await expect(row(page, songs[2]!)).toHaveCount(0);
    await button(page, 'Done editing queue').click();
    // The song after was never loaded: it stands there, paused.
    await nearTheEnd(page, 1);
    await expect.poll(() => titlePlaying(page), { timeout: 15_000 }).toBe(songs[3]);
    await expect(button(page, 'Play')).toBeVisible({ timeout: 30_000 });
    expect(await audios(page)).not.toContainEqual(expect.objectContaining({ paused: false }));

    await context.setOffline(false);
    await expect.poll(() => currentIn(page), { timeout: 30_000 }).toBe(songs[3]);
    const { played } = await music(page);
    expect(played.map((p) => [p.title, p.skipped === true])).toEqual([
      [songs[0], false],
      [songs[1], false],
    ]);
    expect(await nextIn(page)).toEqual([songs[4]]);
    await button(page, 'Play').click();
    await advances(page);
    expect(await titlePlaying(page)).toBe(songs[3]);
  });

  test('goes on playing, unbroken, as the server comes back mid-song', async ({
    page,
    context,
  }) => {
    const songs = await playFive(page, DESKTOP);
    await nearTheEnd(page, 6);
    await nextLoaded(page);
    await context.setOffline(true);
    await expect.poll(() => titlePlaying(page), { timeout: 15_000 }).toBe(songs[1]);
    await advances(page);
    const at = await playedTo(page);
    await context.setOffline(false);
    await expect.poll(() => currentIn(page), { timeout: 30_000 }).toBe(songs[1]);
    expect((await music(page)).played.map((p) => p.title)).toEqual([songs[0]]);
    expect(await titlePlaying(page)).toBe(songs[1]);
    expect(await playedTo(page)).toBeGreaterThan(at);
    await advances(page);
  });

  test('tells the server all that was done while it answered 500, once it recovers', async ({
    page,
  }) => {
    const songs = await playFive(page, DESKTOP);
    await button(page, 'Queue').click();
    let refusals = 0;
    await page.route('**/api/**', (route) => {
      refusals += 1;
      return route.fulfill({ status: 500, json: { error: 'internal' } });
    });
    await takeOut(page, songs[2]!);
    await takeOut(page, songs[3]!);
    // Several tries at it, over more than 10 s.
    await expect.poll(() => refusals, { timeout: 45_000 }).toBeGreaterThan(6);
    expect(await titlePlaying(page)).not.toBe('');
    await page.unroute('**/api/**');
    await expect
      .poll(async () => (await nextIn(page)).filter((title) => songs.includes(title)), {
        timeout: 60_000,
      })
      .not.toContain(songs[3]);
    expect(await nextIn(page)).not.toContain(songs[2]);
  });

  test('pauses and plays at once while the server hangs', async ({ page }) => {
    const songs = await playFive(page, DESKTOP);
    await button(page, 'Queue').click();
    await page.route('**/api/**', () => new Promise<void>(() => undefined));
    await takeOut(page, songs[4]!);
    const paused = () =>
      page.evaluate(() => [...document.querySelectorAll('audio')].every((a) => a.paused));
    for (const [name, then] of [
      ['Pause', true],
      ['Play', false],
      ['Pause', true],
    ] as const) {
      await button(page, name).click();
      await expect.poll(paused, { timeout: 500, intervals: [20] }).toBe(then);
    }
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('shows a song put next out of reach at once', async ({ page, context }) => {
    const songs = await playFive(page, DESKTOP);
    await goWithin(page, '/search?q=never');
    const again = page
      .getByText(songs[0]!, { exact: true })
      .first()
      .locator('xpath=ancestor::div[3]');
    await expect(again.getByRole('button', { name: 'Play next' })).toBeVisible();
    await context.setOffline(true);
    await again.getByRole('button', { name: 'Play next' }).click();
    await button(page, 'Queue').click();
    await expect(row(page, songs[0]!)).toBeVisible();
    await context.setOffline(false);
    await expect.poll(async () => (await nextIn(page))[0], { timeout: 30_000 }).toBe(songs[0]);
  });
});

test.describe('[M1.queue/e] the shell as another person signs in', () => {
  // The sign-ins above are all that server takes in ten minutes.
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    recorded.stop();
    recorded = await serveRecorded({ nothingPlayed: true, music: 'answers' });
  });

  test('keeps one person’s doings from the next to sign in, and tells them at their return', async ({
    page,
  }) => {
    const songs = await playFive(page, DESKTOP);
    const { person } = await sessionOf(page, recorded.origin);
    await button(page, 'Queue').click();
    const commands = '**/api/sessions/this/commands';
    await page.route(commands, (route) => route.fulfill({ status: 503, body: 'down' }));
    await takeOut(page, songs[2]!);

    await signInAs(page, recorded.origin, 'mags');
    await page.unroute(commands);
    const sent: { person?: string }[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/sessions/this/commands')) sent.push(request.postDataJSON());
    });
    await page.reload();
    await page.waitForLoadState('networkidle');
    const other = await sessionOf(page, recorded.origin);
    expect(other.person).not.toBe(person);
    expect(other.queues.music.current).toBeNull();
    expect(sent.filter((body) => body.person !== other.person)).toEqual([]);
    await expect(page.getByText(songs[0]!, { exact: true })).toHaveCount(0);

    await signInAs(page, recorded.origin, null);
    await page.reload();
    await expect
      .poll(() => sent.filter((body) => body.person === person).length, { timeout: 30_000 })
      .toBeGreaterThan(0);
  });
});
