"use strict";
// Service Worker: hält die App-Dateien auf dem Gerät, damit sie ohne Netz startet.
// Messungen berührt er nicht. Bei jeder Änderung an der App VERSION erhöhen, auch in app.js.
const VERSION = "2.0";
const CACHE = "messbaum-" + VERSION;
const DATEIEN = ["./", "index.html", "stil.css", "app.js", "karte.js", "manifest.webmanifest", "symbol-180.png", "symbol-512.png"];

self.addEventListener("install", e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(DATEIEN.map(d => new Request(d, { cache: "reload" }))))));

self.addEventListener("activate", e => e.waitUntil(
  caches.keys()
    .then(namen => Promise.all(namen.filter(n => n.startsWith("messbaum-") && n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim())));

self.addEventListener("message", e => { if (e.data === "uebernehmen") self.skipWaiting(); });

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE)
    .then(c => c.match(e.request, { ignoreSearch: true }))
    .then(treffer => treffer || fetch(e.request)));
});
