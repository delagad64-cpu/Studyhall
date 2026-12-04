// Studyhall offline support: keeps the app files and fonts so saved lessons open without internet.
const CACHE = 'studyhall-v2';

// Save the page and every script, style and font it uses right away, so the first visit is already offline-ready.
async function precache() {
    const c = await caches.open(CACHE);
    const res = await fetch('./', { cache: 'reload' });
    const html = await res.clone().text();
    await c.put('./', res);
    const urls = new Set(['./manifest.webmanifest', './icon.svg']);
    for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) urls.add(m[1]);
    await Promise.all(
        [...urls].map(async (u) => {
            try {
                const r = await fetch(new Request(new URL(u, self.registration.scope).href, { mode: u.startsWith('http') ? 'cors' : 'same-origin' }));
                if (r.ok || r.type === 'opaque') {
                    await c.put(u, r.clone());
                    if (u.includes('fonts.googleapis.com') && r.ok) {
                        const css = await r.clone().text();
                        const fonts = [...css.matchAll(/url\((https:[^)]+)\)/g)].map((x) => x[1]);
                        await Promise.all(fonts.map((f) => fetch(f, { mode: 'cors' }).then((fr) => (fr.ok ? c.put(f, fr) : undefined)).catch(() => undefined)));
                    }
                }
            } catch {
                /* a missing optional file must not block install */
            }
        })
    );
}

self.addEventListener('install', (e) => {
    e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches
            .keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) return; // AI calls always go to the network

    if (req.mode === 'navigate') {
        // Network first so updates arrive, cached page when offline.
        e.respondWith(
            fetch(req)
                .then((res) => {
                    const copy = res.clone();
                    caches.open(CACHE).then((c) => c.put('./', copy));
                    return res;
                })
                .catch(() => caches.match('./').then((r) => r || Response.error()))
        );
        return;
    }

    // Everything else (scripts, styles, fonts): cache first, fill the cache as it is used.
    e.respondWith(
        caches.match(req).then(
            (hit) =>
                hit ||
                fetch(req)
                    .then((res) => {
                        if (res && (res.ok || res.type === 'opaque')) {
                            const copy = res.clone();
                            caches.open(CACHE).then((c) => c.put(req, copy));
                        }
                        return res;
                    })
                    .catch(() => hit || Response.error())
        )
    );
});
