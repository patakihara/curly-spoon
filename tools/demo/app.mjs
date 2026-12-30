// The built site (tools/build.sh) as a web app a phone can install: webApp(html, version, root) → { file name: its content }, the files server.py serves.
import { readFileSync } from 'node:fs';
const NAME = 'Backdrop Nav', TOP = '#080808', BACK = '#212121';   // the status bar's, until the page says its own (client.js), and the gesture bar's: an installed app's is always the manifest's theme_color
const manifest = { id: '/', name: NAME, short_name: NAME, start_url: '/', scope: '/', display: 'standalone', background_color: BACK, theme_color: BACK,
  icons: [192, 512].map(n => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any maskable' })) };
// The page from the network whenever there is one, else as it was last had. Only the app itself is kept: not a redirect to the sign-in, nor its page.
const worker = `const KEPT = 'app';
const isApp = r => r.status === 200 && r.type === 'basic' && !r.redirected && r.headers.get('X-App') === 'demo';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(fetch('/', { redirect: 'manual' }).then(async r => { if (isApp(r)) await (await caches.open(KEPT)).put('/', r); }).catch(() => {})); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate' || new URL(e.request.url).pathname !== '/') return;
  e.respondWith((async () => {
    const cache = await caches.open(KEPT);
    try {
      const r = await fetch(e.request);
      if (isApp(r)) await cache.put('/', r.clone());
      return r;
    } catch (x) { return (await cache.match('/')) || Response.error(); }
  })());
});
`;
export function webApp(html, version, root) {
  const at = f => root + 'tools/demo/' + f, put = (s, a, b) => { if (s.split(a).length !== 2) throw new Error('not once in the page: ' + a); return s.replace(a, () => b); };
  const client = `const VERSION = ${JSON.stringify(version)};\n` + readFileSync(at('client.js'), 'utf8').replace(/<(?=\/script|!--)/gi, '\\x3C');
  let page = put(html, '<title>', `<link rel="manifest" href="/manifest.webmanifest">\n<link rel="icon" href="/icon-192.png">\n<meta name="theme-color" content="${TOP}">\n<meta name="robots" content="noindex">\n<title>`);
  page = put(page, '<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">');   // down to the edges, under the phone's bars where the browser allows it
  const end = page.lastIndexOf('</body>'); page = page.slice(0, end) + `<script>${client}</script>\n` + page.slice(end);
  return { 'index.html': page, 'sw.js': worker, 'manifest.webmanifest': JSON.stringify(manifest, null, 2), 'icon-192.png': readFileSync(at('icon-192.png')), 'icon-512.png': readFileSync(at('icon-512.png')) };
}
