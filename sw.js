/* MB당스클럽: 앱 화면을 휴대폰에 저장해 두고 바로 엶.
   - 열 때: 저장해 둔 화면을 즉시 보여 주고, 뒤에서 새 버전이 있는지 확인해, 있으면 앱이 스스로 바뀜
   - 모임 기록(구글 저장소)과 사진은 건드리지 않음 */
const C = 'mbclub-app-v1', APP = new URL('./', self.registration.scope).href;
const newer = (a, b) => { const x = a.split(/\D+/).map(Number), y = b.split(/\D+/).map(Number); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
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
  if (ov && newer(ov, v)) return;                     // 전달이 늦은 옛 화면으로 되돌아가지 않게
  await c.put(APP, r);
  if (tell && ov && ov !== v) (await self.clients.matchAll({ type: 'window' })).forEach(w => w.postMessage({ t: 'new', v }));
}

/* 열려 있는 앱이 가끔 물어봄: 새 버전이 있으면 알려 줌 */
self.addEventListener('message', e => { if (!e.data || e.data.t !== 'check') return;
  e.waitUntil((async () => { await update(false).catch(() => {});
    const hit = await (await caches.open(C)).match(APP), v = hit && ver(await hit.text());
    if (v && e.data.v && newer(v, e.data.v)) e.source.postMessage({ t: 'new', v }); })()); });

let had = false;
const MARK = APP + '__auto';   // 자동 새로고침이 되는 버전으로 넘어왔다는 표시
self.addEventListener('install', e => { had = !!self.registration.active; self.skipWaiting(); e.waitUntil(update(false).catch(() => {})); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('mbclub-app-') && k !== C) await caches.delete(k);
  const c = await caches.open(C), upgrade = !(await c.match(MARK)) && had;
  await c.put(MARK, new Response('1'));
  await self.clients.claim();
  // 자동 새로고침이 없던 옛 버전을 열어 둔 휴대폰은 한 번만 새 화면으로 바꿔 줌
  if (upgrade) for (const w of await self.clients.matchAll({ type: 'window' })) w.navigate(APP + '?u=1' + new URL(w.url).hash).catch(() => w.postMessage({ t: 'new' }));
})()));
self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url);
  if (q.mode !== 'navigate' || q.method !== 'GET' || (u.origin + u.pathname).replace(/index\.html$/, '') !== APP) return;
  const up = update(true).catch(() => {});
  e.waitUntil(up);
  e.respondWith(caches.open(C).then(c => c.match(APP)).catch(() => null).then(hit => hit || fetch(q)));
});
