const CACHE = 'sijil-shell-v1'
self.addEventListener('install', (e) => { self.skipWaiting() })
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()) })
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      try { const r = await fetch(e.request); c.put(e.request, r.clone()); return r }
      catch { const hit = await c.match(e.request); if (hit) return hit; throw new Error('offline') }
    })
  )
})
