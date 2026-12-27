// Keeps the app itself on the device. Your data is never cached here: it lives in the app's own database.
const CACHE = `sahispend-${VERSION}`;
const OCR = `ocr-${OCR_VERSION}`;
const INBOX = 'shared-inbox';

// Another app shared something to SahiSpend. Hold it on this device until the app opens and reads it.
async function receive(request) {
  const form = await request.formData();
  const inbox = await caches.open(INBOX);
  const text = ['title', 'text', 'url'].map((k) => form.get(k)).filter((v) => typeof v === 'string' && v).join('\n');
  if (text) await inbox.put('/shared/text', new Response(text));
  let n = 0;
  for (const f of form.getAll('files')) if (f instanceof File) await inbox.put(`/shared/file-${n++}`, new Response(f, { headers: { 'x-name': encodeURIComponent(f.name), 'content-type': f.type } }));
  return Response.redirect('/?shared=1', 303);
}
// Large readers are kept the first time they are used, not when the app is installed.
async function keep(name, request) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => (k.startsWith('sahispend-') && k !== CACHE) || (k.startsWith('ocr-') && k !== OCR)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.origin === location.origin && url.pathname === '/share') return e.respondWith(receive(e.request));
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/ocr/')) return e.respondWith(keep(OCR, e.request));
  if (url.pathname.startsWith('/assets/')) return e.respondWith(keep(CACHE, e.request));
  const wanted = e.request.mode === 'navigate' ? '/' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(wanted)).then((hit) => hit ?? fetch(e.request)));
});
