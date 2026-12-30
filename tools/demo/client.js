// What the web app adds around the mockup: it fills the screen, loads the newest version by itself, and takes comments on what is drawn.
// VERSION is put in by app.mjs. The mockup knows nothing of this: a comment finds its component in what React has drawn (platforms/web/draw.js
// gives each its component and its node's key).
{
  const root = document.documentElement, $ = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
  const store = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, keep = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* no room */ } };
  root.requestFullscreen = null; document.querySelector('.bn-full-on').click();   // it fills its window, and never asks for the whole screen
  // The phone's own bars stay, and look like a part of the app: they take the colours of what is at the top and the bottom of it. Where the
  // browser lets the app lie under them (viewport-fit=cover), it keeps clear of them itself; where not, they are coloured as the page says.
  const shell = document.querySelector('.shell'), strip = $('div'), theme = document.querySelector('meta[name="theme-color"]'), inset = {};
  for (const side of ['top', 'bottom']) { inset[side] = $('div'); inset[side].style.cssText = `position:fixed;top:0;width:0;visibility:hidden;height:env(safe-area-inset-${side},0px)`; }
  strip.style.cssText = 'position:fixed;top:0;left:0;right:0;pointer-events:none'; document.body.append(inset.top, inset.bottom, strip);
  const clear = () => { const t = inset.top.offsetHeight, b = inset.bottom.offsetHeight; shell.style.paddingTop = strip.style.height = t + 'px'; window.__bn.safeBottom = b; dispatchEvent(new Event('bn-safe')); };
  const colourAt = y => { for (let e = document.elementsFromPoint(innerWidth / 2, y).find(e => e.closest('.bn-main')); e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (/^rgb\(/.test(c)) return c; } return null; };
  const colour = () => { if (document.hidden) return; const t = colourAt(inset.top.offsetHeight + 2), b = colourAt(innerHeight - 2);
    if (t && theme.content !== t) strip.style.backgroundColor = theme.content = t;
    if (b && root.style.backgroundColor !== b) root.style.backgroundColor = document.body.style.backgroundColor = b; };
  const edges = new ResizeObserver(clear); edges.observe(inset.top); edges.observe(inset.bottom); clear(); setInterval(colour, 150);

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

  // ── asking the server ──
  class SignIn extends Error {}
  async function ask(path, data) {
    const r = await fetch(path, { redirect: 'manual', cache: 'no-store', ...(data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}) });
    if (r.type === 'opaqueredirect' || r.status === 401) throw new SignIn();
    if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || 'error ' + r.status), { refused: r.status < 500 });
    return r.json();
  }

  // ── what was pressed: the components it is in, the innermost first ──
  const fiberOf = el => { const k = Object.keys(el).find(k => k.startsWith('__reactFiber$')); return k && el[k]; };
  const boxOf = f => { const out = [], walk = f => { for (let c = f.child; c; c = c.sibling) { const e = c.stateNode; const r = e instanceof Element && e.getBoundingClientRect(); if (r && r.width && r.height) out.push(r); else walk(c); } }; walk(f);
    if (!out.length) return null; const l = Math.max(0, Math.min(...out.map(r => r.left))), t = Math.max(0, Math.min(...out.map(r => r.top)));   // what of it is on the screen
    return { x: l, y: t, w: Math.min(innerWidth, Math.max(...out.map(r => r.right))) - l, h: Math.min(innerHeight, Math.max(...out.map(r => r.bottom))) - t }; };
  function componentsAt(x, y) {
    const el = document.elementsFromPoint(x, y).find(e => !ui.contains(e) && e.closest('.bn-main')), out = [];
    for (let f = el && fiberOf(el); f; f = f.return) {
      const p = f.memoizedProps; if (!p || typeof p !== 'object' || typeof p.component !== 'string') continue;
      const key = String(p.nodeKey || p.id || ''), last = out[out.length - 1]; if (last && last.component === p.component && (last.key === key || !key)) continue;
      const box = boxOf(f); if (box) out.push({ component: p.component, key, box, item: p.itemId || '' });
    }
    return { el, parts: out };
  }
  const words = id => { const s = id.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase(); return s[0].toUpperCase() + s.slice(1); };
  const place = () => { const i = document.querySelector('[data-harness="panel"] input:not([type="range"])'); return i ? i.value : ''; };

  // ── the look of it: its own, so that it is not taken for a part of the mockup ──
  const css = `
#bn-c{font:15px/1.4 system-ui,sans-serif;color:#1b1b1f;color-scheme:light}
#bn-c *{box-sizing:border-box}
#bn-c button{font:inherit;font-weight:600;border:0;border-radius:10px;min-height:44px;padding:0 14px;background:#e6e6ee;color:inherit;cursor:pointer;touch-action:manipulation}
#bn-c button.go{background:#1f5eff;color:#fff}#bn-c button:disabled{opacity:.45}
#bn-c button:focus-visible,#bn-c textarea:focus-visible{outline:3px solid #7aa2ff;outline-offset:1px}
#bn-c .start{position:fixed;z-index:99990;inset-inline-end:2px;top:50%;translate:0 -50%;width:36px;min-height:44px;padding:0;border-radius:18px;background:rgba(31,94,255,.55);color:#fff;display:grid;place-items:center}
#bn-c .catch{position:fixed;inset:0;z-index:99991;cursor:crosshair;touch-action:none}
#bn-c .box{position:fixed;z-index:99992;pointer-events:none;border:2px solid #1f5eff;background:rgba(31,94,255,.16);border-radius:6px}
#bn-c .sheet{position:fixed;z-index:99993;left:8px;right:8px;max-width:560px;margin:auto;background:#fff;border-radius:16px;padding:12px;box-shadow:0 6px 30px rgba(0,0,0,.45);display:flex;flex-direction:column;gap:10px}
#bn-c .row{display:flex;gap:8px;align-items:center}#bn-c .row>.grow{flex:1;min-width:0}
#bn-c .parts{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none}#bn-c .parts button{flex:none;min-height:40px;font-weight:500;padding:0 12px}#bn-c .parts button[aria-pressed=true]{background:#1f5eff;color:#fff}
#bn-c textarea{width:100%;font:inherit;font-size:16px;color:inherit;background:#f4f4f8;border:1px solid #c9c9d6;border-radius:10px;padding:10px;resize:none;height:84px}
#bn-c .list{overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:12px;max-height:60vh}
#bn-c .one{border-top:1px solid #dcdce6;padding-top:10px;display:flex;flex-direction:column;gap:4px;overflow-wrap:anywhere}#bn-c .one.done .said{color:#6a6a76;text-decoration:line-through}
#bn-c .small{font-size:13px;color:#5b5b68}#bn-c .reply{background:#eaf0ff;border-radius:8px;padding:6px 10px}#bn-c .said,#bn-c .reply{white-space:pre-wrap}
.shell{box-sizing:border-box}.shell,.bn-main,.bn-main [data-harness="frame"]{background:none}
.bn-full-off,.bn-nav{display:none!important}`;
  document.head.append($('style', { textContent: css }));
  const ui = $('div', { id: 'bn-c' }), stage = $('div'), button = (text, onclick, props) => $('button', { type: 'button', textContent: text, onclick, ...props });
  const openButton = $('button', { type: 'button', className: 'start', title: 'Comment', onclick: () => pick() }); openButton.setAttribute('aria-label', 'Comment');
  openButton.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/></svg>';
  ui.append(openButton, stage); document.body.append(ui);
  for (const t of ['keydown', 'keyup', 'keypress']) ui.addEventListener(t, e => { if (e.key === 'Escape' && t === 'keydown') close(); e.stopPropagation(); });

  let busy = false, sheet = null, low = true;   // low: the sheet is at the bottom
  const close = () => { busy = false; sheet = null; stage.replaceChildren(); openButton.hidden = false; openButton.style.display = ''; };
  const settle = () => { if (!sheet) return; const v = window.visualViewport, under = v ? Math.max(0, innerHeight - v.height - v.offsetTop) : 0; Object.assign(sheet.style, low ? { bottom: 12 + Math.max(under, window.__bn.safeBottom || 0) + 'px', top: '' } : { top: 12 + inset.top.offsetHeight + (v ? v.offsetTop : 0) + 'px', bottom: '' }); };
  if (window.visualViewport) for (const t of ['resize', 'scroll']) visualViewport.addEventListener(t, settle);
  const show = (...kids) => { busy = true; openButton.style.display = 'none'; stage.replaceChildren(...kids.filter(Boolean)); settle(); };

  // ── picking, writing ──
  function pick() {
    const draft = store('bn-draft'); if (draft) return write(draft.at, [draft.at], draft.text);
    low = true;
    const box = $('div', { className: 'box', hidden: true }), over = $('div', { className: 'catch' });
    over.onclick = e => { const { el, parts } = componentsAt(e.clientX, e.clientY); if (!parts.length) return; const said = (el.closest('[aria-label]') || el);
      const about = { url: place(), text: (said.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 100), point: [Math.round(e.clientX), Math.round(e.clientY)], screen: [innerWidth, innerHeight], version: VERSION, inside: parts.map(p => p.component).join(' < ') };
      const all = parts.map(p => ({ ...about, component: p.component, node: p.key, item: p.item, box: [p.box.x, p.box.y, p.box.w, p.box.h].map(Math.round) }));
      low = e.clientY < innerHeight / 2; write(all[0], all, ''); };
    sheet = $('div', { className: 'sheet' }, $('div', { className: 'row' }, $('div', { className: 'grow', textContent: 'Tap what you want to comment on' }), button(low ? '↑' : '↓', e => { low = !low; e.target.textContent = low ? '↑' : '↓'; settle(); }, { title: 'Move this out of the way' }), button('All', () => list()), button('×', close, { title: 'Close' })));
    show(over, box, sheet);
  }
  function write(at, all, text) {
    const box = $('div', { className: 'box' }), area = $('textarea', { value: text, placeholder: 'Your comment', id: 'bn-text' }), parts = $('div', { className: 'parts' });
    area.setAttribute('aria-label', 'Your comment');
    const save = button('Save', () => { const queue = store('bn-unsent', []); keep('bn-unsent', [...queue, { id: crypto.randomUUID(), text: area.value.trim(), at }]); keep('bn-draft', null); close(); send(true); }, { className: 'go', disabled: !text.trim() });
    const choose = a => { at = a; const [x, y, w, h] = a.box; Object.assign(box.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' }); [...parts.children].forEach((b, i) => b.setAttribute('aria-pressed', all[i] === a)); hold(); };
    const hold = () => keep('bn-draft', area.value.trim() ? { at, text: area.value } : null);
    area.oninput = () => { save.disabled = !area.value.trim(); hold(); };
    parts.append(...all.map(a => button(words(a.component), () => choose(a))));
    sheet = $('div', { className: 'sheet' }, parts, area, $('div', { className: 'row' }, button('Cancel', () => { keep('bn-draft', null); close(); }), $('div', { className: 'grow' }), save));
    show($('div', { className: 'catch' }), box, sheet); choose(at); area.focus({ preventScroll: true });
  }

  // ── the comments there are ──
  async function list(problem) {
    low = true; const body = $('div', { className: 'list' }, 'Loading…'), again = p => ask(...p).then(() => list(), e => list(e));
    sheet = $('div', { className: 'sheet' }, $('div', { className: 'row' }, $('strong', { className: 'grow', textContent: 'Comments' }), button('Add', () => pick()), button('×', close, { title: 'Close' })), problem ? tell(problem) : null, body);
    show($('div', { className: 'catch', onclick: close }), sheet); const mine = sheet;
    let all = []; try { all = (await ask('/comments')).comments; } catch (e) { if (sheet === mine) body.replaceChildren(tell(e)); }
    if (sheet !== mine) return;
    const unsent = store('bn-unsent', []).map(c => ({ ...c, state: 'unsent' })), rank = { unsent: 0, open: 1, done: 2 };
    const rows = [...unsent, ...all.reverse()].sort((a, b) => rank[a.state] - rank[b.state]).map(c => $('div', { className: 'one ' + c.state }, $('div', { className: 'said', textContent: c.text }),
      $('div', { className: 'small', textContent: [c.at.component && words(c.at.component), c.at.text, c.at.url, c.state === 'unsent' ? 'not sent yet' : new Date(c.made).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ') }),
      c.reply ? $('div', { className: 'reply', textContent: 'Claude: ' + c.reply }) : null,
      c.state === 'unsent' ? null : $('div', { className: 'row' }, button(c.state === 'done' ? 'Open again' : 'Done', () => again(['/comments/' + c.id, { state: c.state === 'done' ? 'open' : 'done' }])), button('Delete', () => again(['/comments/' + c.id, { state: 'deleted' }])))));
    if (rows.length || body.textContent === 'Loading…') body.replaceChildren(...(rows.length ? rows : ['No comments yet.']));
  }
  const tell = e => e instanceof SignIn ? $('div', { className: 'row' }, $('div', { className: 'grow', textContent: 'You need to sign in again.' }), button('Sign in', () => location.reload(), { className: 'go' })) : $('div', { textContent: e.refused ? 'That did not work: ' + e.message : 'No connection to the server.' });

  // what is written is kept on the phone until the server has it
  let sending = false, noted = 0;
  function note(kids) { clearTimeout(noted); if (busy) return; sheet = $('div', { className: 'sheet' }, kids); low = true; stage.replaceChildren(sheet); settle(); noted = setTimeout(() => { if (!busy) stage.replaceChildren(); }, 3500); }
  async function send(say) {
    if (sending) return; sending = true;
    try { for (let q; (q = store('bn-unsent', [])).length;) { await ask('/comments', q[0]); keep('bn-unsent', store('bn-unsent', []).filter(c => c.id !== q[0].id)); } if (say) note($('div', { textContent: 'Comment saved.' })); }
    catch (e) { if (say) note($('div', {}, 'Your comment is kept on this phone. ', tell(e))); }
    sending = false;
  }

  // ── the newest version: looked for when the app is opened or come back to, and each minute; never under the hands of someone using it ──
  let touched = 0; for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => { touched = Date.now(); }, true);
  async function check(back) {
    if (document.hidden) return; send();
    let v = ''; try { v = (await ask('/version')).version; } catch (e) { if (e instanceof SignIn && back && !busy) note(tell(e)); return; }
    if (!v || v === VERSION || busy || (!back && Date.now() - touched < 15000)) return;
    try { if (sessionStorage.getItem('bn-tried') === v) return; sessionStorage.setItem('bn-tried', v); } catch (e) { return; }
    location.reload();
  }
  document.addEventListener('visibilitychange', () => check(true)); addEventListener('online', () => check()); setInterval(() => check(), 60000); check(true);
}
