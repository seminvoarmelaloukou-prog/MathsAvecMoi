/* Campus Flex – service worker (v2)
   Principe conservé : le réseau passe toujours en premier (tes mises à jour
   GitHub s'affichent tout de suite). Le cache sert de secours hors connexion.
   Nouveau : toutes les pages et fichiers du site déjà visités sont gardés,
   ainsi que les bibliothèques Firebase. Aucune donnée Firebase (cours, notes,
   comptes) n'est mise en cache ici. */
const CACHE = "cf-v2";
const A_PRECHARGER = [
  "index.html", "offline.html", "manifest.webmanifest", "pwa-192.png", "pwa-512.png",
  "matieres.html", "profil.html", "firebase-config.js", "auth-guard.js", "pwa.js",
  "roles.js", "page-classe.js", "programme.js", "logo-nav.js", "logo-icone.png",
  "campus.css", "campus-menu.js", "traducteur.js"
];
const SDK_FIREBASE = /^https:\/\/www\.gstatic\.com\/firebasejs\//;

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.allSettled(A_PRECHARGER.map(function (u) { return cache.add(u); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (noms) {
      return Promise.all(noms.filter(function (n) { return n !== CACHE; }).map(function (n) { return caches.delete(n); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function garder(req, res) {
  // On ne garde que les réponses complètes (200), jamais les morceaux de vidéo (206)
  if (res && res.status === 200) {
    const copie = res.clone();
    caches.open(CACHE).then(function (c) { c.put(req, copie); });
  }
}

self.addEventListener("fetch", function (e) {
  const req = e.request;
  if (req.method !== "GET") { return; }
  if (req.headers.has("range")) { return; } // vidéos / gros fichiers : jamais touchés

  const url = new URL(req.url);

  // Bibliothèques Firebase (adresses versionnées, donc sûres à garder) : cache d'abord
  if (SDK_FIREBASE.test(req.url)) {
    e.respondWith(
      caches.match(req).then(function (r) {
        if (r) { return r; }
        return fetch(req).then(function (res) {
          if (res && (res.status === 200 || res.type === "opaque")) {
            const copie = res.clone();
            caches.open(CACHE).then(function (c) { c.put(req, copie); });
          }
          return res;
        });
      })
    );
    return;
  }

  // Tout le reste hors du site (Firebase données, Google, YouTube…) : jamais touché
  if (url.origin !== location.origin) { return; }

  // Pages : réseau d'abord ; en secours, la page gardée, sinon « hors ligne »
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then(function (res) {
        garder(req, res);
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (r) {
          return r || caches.match("offline.html");
        });
      })
    );
    return;
  }

  // Fichiers du site (js, css, images…) : réseau d'abord, copie gardée en secours
  e.respondWith(
    fetch(req).then(function (res) {
      garder(req, res);
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true });
    })
  );
});
