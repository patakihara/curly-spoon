export default async ({ click, dump, back, type, at, scroll, sim, reset, wide, fresh, step, page }) => {
  // browse: back layer, filters, a person, an album, a shelf, scrolling
  await click('Reveal back layer'); await click('Music'); await click('Newest'); await at(0.5, 0.405);
  await click('Maren Holt'); await dump('person'); await scroll(300); await scroll(-300); await click('Songs'); await click('Albums'); await click('Paper Satellites'); await dump('album from person'); await back(); await back();
  await click('Artists to know'); await dump('shelf'); await scroll(250); await scroll(-250); await click('Back');
  await click('Velvet Station'); await dump('album from browse'); await back();
  await scroll(400); await scroll(-400); await click('All'); await click('Reveal back layer'); await back();
  await reset();
  // library: More, view switch, a kind tab
  await click('Library'); await click('Reveal back layer'); await click('More'); await dump('more'); await click('Folk'); await click('Close'); await click('List'); await click('Grid'); await click('Audiobooks'); await click('Music'); await dump('lib end'); await back(); await back();
  await click('Library'); await dump('lib again');
  await reset();
  // search: typing and picking
  await click('Search'); await click('css:input'); await type('blue'); await dump('typed'); await click('Blue Hours'); await dump('picked'); await click('Show as grid'); await click('Clear search'); await back();
  await reset();
  // queue: play, play next, play last
  await click('Library'); await click('item:Blue Hours'); await dump('bh'); await click('Play'); await click('Close'); await click('item:Broken Echo'); await click('Next'); await click('Last'); await click('Velvet Machine'); await click('More options for Broken Echo'); await click('Copy link'); await click('Close');
  if (!wide) await reset();
  else {   // the wide peek card stops opening after a reset, in both builds: load again and queue something
    await fresh(); await click('Library'); await click('item:Broken Echo'); await click('Velvet Machine'); await click('Back'); await click('Browse');
  }
  await dump('before np');
  // a tap on the menu's scrim, where the menu is still open (it closes itself on a choice; builds before that left it open)
  const offMenu = () => step('at 0.5,0.2', async () => { if (await page.locator('[role="menu"]').count()) { const r = await page.locator('[data-harness="frame"] > [data-harness="frame"]').boundingBox(); await page.mouse.click(r.x + r.width * .5, r.y + r.height * .2); } });
  // now playing: open, tabs, sheet, menu pages, close
  if (wide) await at(0.46, 0.945); else await at(0.3, 0.89); await dump('np'); await click('Pause'); await click('Next track'); await click('Shuffle'); await click('Repeat'); await click('Lyrics'); await dump('lyrics'); await click('Related'); await click('Up next'); await dump('upnext'); await back(); await click('More options'); await dump('npmenu'); await click('Recently played'); await offMenu(); await dump('recent'); await click('Back'); await click('More options'); await click('Saved'); await offMenu(); await back(); await dump('after saved'); await click('Close player'); await dump('closed');
  await reset();
  // menu, settings and a sub-page, account
  await click('Open menu'); await dump('drawer'); await click('Settings'); await dump('settings'); await click('Fliboo'); await dump('sub'); await click('Back'); await click('Back');
  if (!wide) await click('Open menu'); await click('css:[aria-label="Account"]:not([disabled])'); await dump('account'); await click('Close'); await dump('after account');
  // overlays
  await sim('Open dialog'); await dump('dialog'); await back(); await sim('Show snackbar'); await back();
  // sign out and in
  if (!wide) await click('Open menu'); await click('css:[aria-label="Account"]:not([disabled])'); await click('Sign out'); await dump('gate'); await click('Sign in'); await dump('signed');
  await reset();
  // states
  await sim('Offline'); await click('Library'); await click('Browse'); await sim('Offline'); await sim('Failing data'); await click('Search'); await sim('Failing data'); await sim('Reduced motion'); await click('Library'); await click('item:Broken Echo'); await back();
};
