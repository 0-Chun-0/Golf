// Permet de jouer sans réseau. Avec du réseau, la dernière version en ligne est toujours prioritaire.
const CACHE = 'golf3d';
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.187.0/';
const FILES = [
  './', 'index.html', 'style.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png',
  'js/main.js', 'js/catalog.js', 'js/clubs.js', 'js/courses.js', 'js/physics.js', 'js/players.js',
  'js/rules.js', 'js/history.js', 'js/news.js', 'js/scan.js', 'js/scan-templates.js', 'js/sound.js', 'js/textures.js',
  THREE_URL + 'build/three.module.js', THREE_URL + 'build/three.core.js',
  THREE_URL + 'examples/jsm/controls/OrbitControls.js'
];
const WAIT = 5000; // réseau trop lent : on prend la copie du téléphone

self.addEventListener('install', e => {
  self.skipWaiting();
  // Un fichier manquant ne doit pas empêcher l'installation
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(FILES.map(f => c.add(new Request(f, { cache: 'reload' }))))));
});

self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Télécharge tous les parcours, demandé par la page une fois le jeu lancé
self.addEventListener('message', e => {
  if (!Array.isArray(e.data?.courses)) return;
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    for (const url of e.data.courses) {
      try { if (!(await c.match(url))) await c.add(url); } catch (err) {}
    }
    e.source?.postMessage({ offlineReady: true });
  })());
});

async function fromNetwork(req, cache) {
  const res = await fetch(req, req.mode === 'navigate' ? undefined : { cache: 'no-cache' });
  if (res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', e => {
  const { request: req } = e;
  if (req.method !== 'GET') return;
  const own = req.url.startsWith(self.registration.scope);
  const lib = req.url.startsWith(THREE_URL);
  if (!own && !lib) return;
  if (req.url.includes('?en-ligne=')) return; // vérification de version : toujours en direct
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(req, { ignoreSearch: true });
    if (lib && saved) return saved; // version figée, inutile de la redemander
    const network = fromNetwork(req, cache);
    if (!saved) return network;
    network.catch(() => {});
    const late = new Promise(done => setTimeout(() => done(saved), WAIT));
    return Promise.race([network.catch(() => saved), late]);
  })());
});
