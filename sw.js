/* Bliblioteca — Service Worker: shell + descargas temporales offline */
const CACHE = "bliblioteca-v5";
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

  /* RED PRIMERO para todo: el código y los libros siempre frescos;
     la caché solo resuelve cuando NO hay conexión (descargas offline).
     (La estrategia anterior era cache-first y congelaba el JS viejo.) */
  e.respondWith(
    fetch(req).then((r) => {
      if (r.ok) {
        const copia = r.clone();
        caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => {});
      }
      return r;
    }).catch(() =>
      caches.match(req).then((hit) => hit || caches.match(req.url))
    )
  );
});
