/* Bliblioteca — Service Worker: shell + descargas temporales offline */
const CACHE = "bliblioteca-v3";
const SHELL = [
  "./",
  "./index.html",
  "./css/estilos.css",
  "./js/app.js",
  "./js/fase3.js",
  "./manifest.json",
  "./icono.svg",
  "./fonts/InterVariable.woff2",
  "./vendor/epub.min.js",
  "./vendor/jszip.min.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  /* EPUBs y portadas (API con token): cache-first — aquí viven las descargas */
  if (url.pathname.includes("/epub") || url.pathname.includes("/portada")) {
    e.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(req.url);
        if (hit) return hit.clone();
        const r = await fetch(req);
        if (r.ok) c.put(req.url, r.clone());
        return r;
      }).catch(() => caches.match(req.url))
    );
    return;
  }

  /* API (catálogo, progreso, notas…): network-first con respaldo offline */
  if (url.pathname.startsWith("/api/")) {
    e.respondWith(
      fetch(req).then((r) => {
        if (r.ok) caches.open(CACHE).then((c) => c.put(req, r.clone()));
        return r;
      }).catch(() => caches.match(req))
    );
    return;
  }

  /* Shell estático de la app: cache-first con actualización silenciosa */
  if (url.origin === self.location.origin) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((r) => {
        if (r.ok) caches.open(CACHE).then((c) => c.put(req, r.clone()));
        return r;
      }))
    );
  }
});
