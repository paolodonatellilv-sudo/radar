// Conserva i file di Radar sul telefono, cosi l'app si apre anche senza internet.
// Per aggiornare l'app dopo una modifica ai file: cambia il numero qui sotto (v1 -> v2).
const CACHE = "radar-v1";
const FILE = [
  "./",
  "css/style.css",
  "js/app.js",
  "site.webmanifest",
  "icon.png",
  "icon.svg",
  "favicon.ico",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(FILE)).then(() => self.skipWaiting())
  );
});

// Toglie le vecchie copie quando cambia il numero della versione.
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((nomi) => Promise.all(nomi.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

// Prima la copia sul telefono (veloce, funziona offline), e intanto la aggiorno da internet.
// Solo i file di Radar: GitHub, traduzioni e avatar passano normalmente.
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET" || new URL(r.url).origin !== location.origin) return;

  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const copia =
        (await cache.match(r, { ignoreSearch: true })) ||
        (r.mode === "navigate" ? await cache.match("./") : undefined);
      const rete = fetch(r)
        .then((risposta) => {
          if (risposta.ok) cache.put(r, risposta.clone());
          return risposta;
        })
        .catch(() => undefined);
      if (copia) {
        e.waitUntil(rete);
        return copia;
      }
      return (await rete) || Response.error();
    })()
  );
});
