/* Manifest version: LmZTllGS */
// Precache the app shell and runtime, not unused themes, debug assets, or API responses.
self.importScripts('./service-worker-assets.js');

const prefix = 'myblazorapp-offline-';
const cacheName = `${prefix}${self.assetsManifest.version}`;
const scope = new URL(self.registration.scope);
const index = new URL('index.html', scope).href;
const routes = new Set(['', 'html-editor']);
const shellAssets = new Set([
    'index.html', 'manifest.webmanifest', 'favicon.png', 'icon-192.png', 'icon-512.png',
    'css/app.css', 'lib/bootstrap/dist/css/bootstrap.min.css', 'js/html-editor.js'
]);

function isAppAsset(path) {
    return shellAssets.has(path)
        || /^_framework\/.*\.(?:wasm|js|mjs|json|dat|blat)$/.test(path)
        || /^_content\/Radzen\.Blazor\/.*(?:\/material(?:-base)?\.css|\.(?:js|woff2?))$/.test(path);
}

self.addEventListener('install', event => event.waitUntil((async () => {
    const requests = self.assetsManifest.assets
        .filter(asset => isAppAsset(asset.url))
        .map(asset => new Request(new URL(asset.url, scope), { integrity: asset.hash, cache: 'reload' }));
    const cache = await caches.open(cacheName);
    await cache.addAll(requests);
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
        .filter(key => key !== cacheName && (key.startsWith(prefix) || key.startsWith('offline-cache-')))
        .map(key => caches.delete(key)));
})()));

self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    if (event.request.method !== 'GET' || !url.href.startsWith(scope.href))
        return;

    const path = url.pathname.slice(scope.pathname.length);
    if (event.request.mode === 'navigate' && routes.has(path.replace(/\/$/, ''))) {
        event.respondWith((async () => (await (await caches.open(cacheName)).match(index))
            || fetch(event.request))());
    } else if (isAppAsset(path)) {
        event.respondWith((async () => (await (await caches.open(cacheName)).match(event.request))
            || fetch(event.request))());
    }
});
