/* Bliblioteca — Service Worker: shell + descargas temporales offline */
const CACHE = "bliblioteca-v6";
const SHELL = [
  "./",
  "./index.html",
  "./css/estilos.css?v=4.2",
  "./js/app.js?v=4.2",
  "./js/fase3.js?v=4.2",
  "./manifest.json",
  "./icono.svg",
  "./fonts/InterVariable.woff2",
  "./vendor/epub.min.js?v=4.2",
  "./vendor/jszip.min.js?v=4.2",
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

  const guardar = (r) => {
    if (r && r.ok) {
      const copia = r.clone();
      caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => {});
    }
    return r;
  };

  /* CÓDIGO DE LA APP: red primero (los fixes llegan al instante) */
  const esCodigo = /\.(html|js|css)$/.test(url.pathname) || url.pathname.endsWith("/");
  if (esCodigo && url.origin === self.location.origin) {
    e.respondWith(
      fetch(req).then(guardar).catch(() => caches.match(req).then((h) => h || caches.match(req.url)))
    );
    return;
  }

  /* LIBROS Y VENDOR: servir caché al instante y refrescar en segundo plano
     (rápido en móvil; la próxima apertura ya trae lo nuevo; offline sigue igual) */
  e.respondWith(
    caches.match(req).then((hit) => {
      const red = fetch(req).then(guardar).catch(() => hit);
      return hit || red;
    })
  );
});
