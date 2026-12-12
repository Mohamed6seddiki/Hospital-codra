// Caches the app shell only. API responses hold patient data and are never cached.
const CACHE = 'sijil-shell-v2'
self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api')) return
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      try {
        const r = await fetch(e.request)
        if (r.ok) c.put(e.request, r.clone())
        return r
      } catch (err) {
        const hit = await c.match(e.request)
        if (hit) return hit
        throw err
      }
    })
  )
})
