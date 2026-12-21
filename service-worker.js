/* Manifest version: CAL9R7dx */
self.importScripts("./service-worker-assets.js");
try {
  // Optional build ID covers post-publish output that the SDK manifest cannot see.
  self.importScripts("./profile-worker-release.js");
} catch { /* Plain dotnet publish has only the SDK's version. */ }

const scope = new URL(self.registration.scope);
const prefix = "rich-profile-v1:" + scope.pathname + ":";
const version = self.assetsManifest.version + ":" + (self.profileRelease ?? "default");
const coreKey = prefix + version + ":core";
const readKey = prefix + version + ":reading";
const supportKey = prefix + version + ":support";
const keep = new Set([coreKey, readKey, supportKey]);
const at = path => new URL(path, scope).href;

const required = [
  "offline.html", "css/profile.css", "css/runtime.css", "js/theme.js", "js/profile-runtime.js",
  "rh-mark.svg", "rh-icon-192.png", "rh-icon-512.png", "rh-icon-mask.png", "manifest.webmanifest",
];
const core = new Set([
  ...required,
  "css/features.css",
  "content/site.json",
  ...self.assetsManifest.assets.map(asset => asset.url)
    .filter(path => path.startsWith("_framework/") && !/\.(?:gz|br|pdb|map)$/i.test(path))
]);
const slug = "[a-z0-9]+(?:-[a-z0-9]+)*";
const articles = new RegExp("^(?:blog|projects)/" + slug + "$");
const pages = new Set(["", "index.html", "about", "blog", "blog/archive", "blog/tags", "blog/categories",
  "projects", "now", "timeline", "search"]);
const publicData = new RegExp("^(?:content/(?:site|search)\\.json|content/docs/(?:blog|projects|pages)/" + slug + "\\.json)$");
const readingSupport = /^(?:vendor\/(?:mermaid(?:\.min\.js|\/)|katex\/|highlight\/)|content\/assets\/|assets\/)/;

function relative(url) {
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return null;
  return url.pathname.slice(scope.pathname.length);
}
function routePath(path) {
  const normal = path.replace(/\/$/, "");
  if (!pages.has(normal) && !articles.test(normal)) return null;
  if (normal === "index.html" || normal === "") return "";
  return normal + "/";
}
function usable(response, type = "") {
  if (!response.ok || response.redirected || response.type === "opaque") return false;
  if (response.url && relative(new URL(response.url)) === null) return false;
  return !type || (response.headers.get("content-type") ?? "").includes(type);
}
async function save(key, url, response, limit = 100) {
  try {
    const cache = await caches.open(key);
    await cache.delete(url);
    await cache.put(url, response);
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map(key => cache.delete(key)));
  } catch { /* Quota or private browsing must not prevent a network response. */ }
}
async function read(key, url) {
  try { return await (await caches.open(key)).match(url); }
  catch { return undefined; }
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(coreKey);
    const available = new Set(self.assetsManifest.assets.map(asset => asset.url));
    const wanted = [...core].filter(path => required.includes(path) || available.has(path));
    await cache.addAll(wanted.map(path => new Request(at(path), { cache: "reload" })));
    // A newly installed release can always offer its own offline homepage after restart.
    try {
      const home = await fetch(at(""), { cache: "no-store" });
      if (usable(home, "text/html")) await cache.put(at(""), home);
    } catch { /* Installation still retains the dedicated offline page. */ }
    // Updates wait until older tabs close to avoid swapping framework files under Blazor.
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && !keep.has(key)).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function fresh(request, bucket, key, type, limit, fallback) {
  try {
    const response = await fetch(request, { cache: "no-store" });
    if (usable(response, type)) await save(bucket, key, response.clone(), limit);
    else if (response.status === 404 || response.status === 410) {
      try { await (await caches.open(bucket)).delete(key); } catch { /* no cache */ }
    }
    return response;
  } catch {
    return await read(bucket, key) ?? fallback();
  }
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const path = relative(new URL(request.url));
  if (path === null) return;
  const key = at(path);
  if (request.mode === "navigate") {
    const route = routePath(path);
    const offline = async () => {
      const fallback = await read(coreKey, at("offline.html"));
      return fallback ? new Response(await fallback.blob(), { status: 503, headers: fallback.headers }) : Response.error();
    };
    if (route === null) event.respondWith(fetch(request).catch(offline));
    else event.respondWith(fresh(request, readKey, at(route), "text/html", 100, async () =>
      (route === "" ? await read(coreKey, at("")) : undefined) ?? offline()));
  } else if (publicData.test(path)) {
    event.respondWith(fresh(request, readKey, key, "json", 100, async () =>
      (path === "content/site.json" ? await read(coreKey, key) : undefined) ??
      new Response('{"offline":true}', {status:503, headers:{"Content-Type":"application/json"}})));
  } else if (core.has(path)) {
    event.respondWith((async () => await read(coreKey, key) ?? fetch(request))());
  } else if (readingSupport.test(path)) {
    event.respondWith(fresh(request, supportKey, key, "", 128, () => Response.error()));
  }
});
self.addEventListener("message", event => {
  if (event.data?.type !== "PROFILE_REMEMBER_ROUTE" || !event.source?.url) return;
  let route;
  try {
    if (relative(new URL(event.source.url)) === null) return;
    const path = relative(new URL(event.data.url));
    route = path === null ? null : routePath(path);
  } catch { return; }
  if (route === null) return;
  event.waitUntil((async () => {
    const path = route.replace(/\/$/, "");
    const url = at(route);
    await Promise.allSettled([
      warm(url, "text/html"),
      (["about", "now", "timeline"].includes(path)) ? warm(at("content/docs/pages/" + path + ".json"), "json") :
        (articles.test(path) && !pages.has(path)) ? warm(at("content/docs/" + path + ".json"), "json") :
        Promise.resolve(),
    ]);
  })());
});
async function warm(url, type) {
  const response = await fetch(url, { cache: "no-store" });
  if (usable(response, type)) await save(readKey, url, response);
}
