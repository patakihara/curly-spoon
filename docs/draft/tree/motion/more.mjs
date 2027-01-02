import { open, close } from './probe.mjs'; const p = await open();
const top = () => p.evaluate(() => +document.querySelector('[data-piece=frontLayer]').getBoundingClientRect().top.toFixed(1)), left = () => p.evaluate(() => ({ copies: [...document.querySelectorAll('#phone div')].filter(x => x.style.zIndex > 2e9).length, stills: document.querySelectorAll('[data-still]').length, running: document.getAnimations().length, hidden: [...document.querySelectorAll('#phone [data-item-id] [data-piece=image]')].filter(x => x.style.visibility === 'hidden').length, groups: [...document.querySelectorAll('[data-piece=groupHeader]')].length, items: document.querySelectorAll('[data-item-id]').length, opacity: getComputedStyle(document.querySelector('[data-piece=content]')).opacity }));
const send = i => p.evaluate(i => H.send(i), i), wait = ms => p.waitForTimeout(ms);
await send({ type: 'switchDeck', deck: 'library' }); await wait(4000); console.log('library', JSON.stringify(await left()));
// interrupted: half way down it is sent up again. Does it go on from where it is?
await send({ type: 'toggleExpanded' }); await wait(700); const a = await top(); await send({ type: 'toggleExpanded' }); await wait(30); const b = await top(); await wait(4000); console.log('turned back at', a, 'goes on from', b, 'ends at', await top(), JSON.stringify(await left()));
// a swap that makes the change midway, and slides
await send({ type: 'setParams', values: { tab: 'podcasts' } }); await wait(300); const t = await p.evaluate(() => H.ms.decks.library.stack[0].page.params.tab); await wait(900); const u = await p.evaluate(() => H.ms.decks.library.stack[0].page.params.tab); await wait(4000); console.log('tab slides: at 300ms', t, 'at 1200ms', u, JSON.stringify(await left()));
await send({ type: 'setParams', values: { view: 'grid', tab: 'audiobooks' } }); await wait(4500); console.log('again', JSON.stringify(await left()));
// open and close at once
const op = () => p.evaluate(() => document.querySelector('[data-piece=frontLayer] [data-item-id]').click()); await op(); await wait(500); await send({ type: 'back' }); await wait(5000); console.log('opened, left at once', JSON.stringify(await left()), await top());
// right to left
await p.evaluate(() => H.model.dispatch({ type: 'setPrefs', prefs: { locale: 'he' } })); await p.evaluate(() => H.redraw()); await wait(300); await op(); await wait(5000); console.log('rtl open', JSON.stringify(await left())); await close();
