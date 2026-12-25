/* MB당스클럽: 앱 화면을 휴대폰에 저장해 두고 바로 엶.
   - 열 때: 저장해 둔 화면을 즉시 보여 주고, 뒤에서 새 버전이 있는지 확인해 다음에 열 때 씀
   - 모임 기록(구글 저장소)과 사진은 건드리지 않음 */
const C = 'mbclub-app-v1', APP = new URL('./', self.registration.scope).href;
const ver = t => (t.match(/매니저 v([\d.-]+)/) || [])[1];

async function update(tell) {
  const c = await caches.open(C), old = await c.match(APP);
  const r = await fetch(APP, { cache: 'no-cache' });
  if (!r.ok || r.redirected) return;
  const tag = r.headers.get('etag');
  if (old && tag && tag === old.headers.get('etag')) return;
  const v = ver(await r.clone().text());
  if (!v) return;                                     // 앱 화면이 아니면 저장하지 않음
  const ov = old && ver(await old.text());
  await c.put(APP, r);
  if (tell && ov && ov !== v) (await self.clients.matchAll({ type: 'window' })).forEach(w => w.postMessage({ t: 'new' }));
}

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(update(false).catch(() => {})); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('mbclub-app-') && k !== C) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url);
  if (q.mode !== 'navigate' || q.method !== 'GET' || (u.origin + u.pathname).replace(/index\.html$/, '') !== APP) return;
  const up = update(true).catch(() => {});
  e.waitUntil(up);
  e.respondWith(caches.open(C).then(c => c.match(APP)).catch(() => null).then(hit => hit || fetch(q)));
});
