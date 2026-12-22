// Incrémenter la version à chaque mise à jour des fichiers pour invalider l'ancien cache.
const CACHE_NAME = "cpa-v5";

const urlsToCache = [
    "./",
    "./index.html",
    "./style.css",
    "./app.js",
    "./manifest.json",
    "./logo.png",
    "./logo-192.png",
    "./logo-512.png",
    "./vendor/xlsx.full.min.js",
    "./vendor/jspdf.umd.min.js",
    "./vendor/jspdf.plugin.autotable.min.js",
    "./vendor/fonts/IBMPlexSans-Variable.woff2",
    "./vendor/fonts/IBMPlexMono-Regular.woff2",
    "./vendor/fonts/IBMPlexMono-Medium.woff2"
];

self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(urlsToCache))
            .then(() => self.skipWaiting())
    );
});

// Supprime les caches des versions précédentes.
self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

// Réseau d'abord (pour récupérer les mises à jour), cache en secours (hors ligne).
self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") return;

    event.respondWith(
        fetch(event.request)
            .then(response => {
                if (response && response.ok && new URL(event.request.url).origin === self.location.origin) {
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
                }
                return response;
            })
            .catch(() => caches.match(event.request))
    );
});
