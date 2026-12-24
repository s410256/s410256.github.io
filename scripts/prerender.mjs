// Snapshot the actual Blazor Razor components, rather than maintaining a second template hierarchy.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { servePreview } from './preview-serve.mjs';
import { publicRoutes } from './site-routes.mjs';

const root = resolve(process.argv[2] || 'publish/wwwroot');
const siteUrl = new URL(process.env.SITE_URL || 'https://www.richhuang.dev/');
if (siteUrl.protocol !== 'https:' || siteUrl.username || siteUrl.password ||
    siteUrl.search || siteUrl.hash || !/^\/(?:[a-zA-Z0-9_.-]+\/)*$/.test(siteUrl.pathname)) {
  throw new Error('SITE_URL must be a canonical HTTPS URL with a trailing slash (optionally including a GitHub Pages base path).');
}
const prefix = siteUrl.pathname;
const site = JSON.parse(await readFile(resolve(root, 'content/site.json'), 'utf8'));
const routes = publicRoutes(site);
const paths = new Set();
for (const info of routes) {
  if (!/^(?:[a-z0-9-]+\/)*$/.test(info.path) || paths.has(info.path)) throw new Error('Invalid or duplicate route: ' + info.path);
  paths.add(info.path);
}
const address = (path = '') => new URL(path, siteUrl).href;
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch]);
const fileOf = (path) => resolve(root, path, 'index.html');
const rawShell = await readFile(fileOf(''), 'utf8');
const appMarker = /(<div id="app">)[\s\S]*?(<div id="blazor-error-ui")/;
const shell = rawShell.replace(/<!-- STATIC_ROUTE_META_BEGIN -->[\s\S]*?<!-- STATIC_ROUTE_META_END -->\n?/, '')
  .replace(/<base href="[^"]*">/, '<base href="' + escape(prefix) + '">')
  .replace(appMarker, (_, opening, errorStart) => opening + '<div class="boot"><span>RH.</span><p role="status">正在開啟個人誌…</p></div></div>\n  ' + errorStart);
const previews = [];
if (!appMarker.test(shell)) throw new Error('Cannot find the Blazor app shell.');

for (const route of routes) {
  await mkdir(resolve(root, route.path), { recursive: true });
  await writeFile(fileOf(route.path), shell);
}
await writeFile(resolve(root, '404.html'), shell);
const offlineFile = resolve(root, 'offline.html');
const offlineDocument = await readFile(offlineFile, 'utf8');
await writeFile(offlineFile, offlineDocument.replace(/<base href="[^"]*">/, '<base href="' + escape(prefix) + '">'));
const server = await servePreview(root, prefix);
let browser;
try {
  const executablePath = process.env.CHROMIUM_PATH || undefined;
  browser = await chromium.launch({ executablePath, args:['--no-sandbox'] });
  const context = await browser.newContext({ serviceWorkers: 'block', colorScheme: 'light' });
  await context.addInitScript(() => { window.__profilePrerender = true; });
  await context.route('**/*', route => new URL(route.request().url()).origin === server.origin
    ? route.continue() : route.abort());
  // A small bounded pool speeds up build without overwhelming a runner on large blogs.
  let next = 0;
  await Promise.all(Array.from({length: Math.min(3, routes.length)}, async () => {
    const page = await context.newPage();
    try {
      for (;;) {
        const route = routes[next++];
        if (!route) return;
        const response = await page.goto(server.origin + prefix + route.path);
        if (response?.status() !== 200) throw new Error('Prerender HTTP failure: ' + route.path);
        await page.locator('#app main h1').first().waitFor({ timeout: 30_000 });
        await page.waitForFunction(() => {
          const app = document.querySelector('#app');
          return app?.querySelector('.main-nav a') &&
            !app.querySelector('.content-notice[role="status"], [data-prerender-pending]');
        }, undefined, { timeout: 30_000 });
        const body = await page.evaluate(() => {
          const app = document.getElementById('app');
          if (!app || app.querySelector('.content-notice[role="alert"]')) throw new Error('App content failed to load.');
          const cloned = app.cloneNode(true);
          cloned.querySelectorAll('script').forEach(node => node.remove());
          for (const node of cloned.querySelectorAll('a[href]')) {
            const href = node.getAttribute('href');
            if (href.startsWith(location.origin + '/')) node.setAttribute('href', href.slice(location.origin.length));
          }
          return cloned.innerHTML;
        });
        if (!body.includes('<h1')) throw new Error('Prerender body is empty: ' + route.path);
        previews.push([route, body]);
      }
    } finally { await page.close(); }
  }));
} finally { if (browser) await browser.close(); await server.close(); }

const optionalImage = address('social-card.png');
for (const [route, body] of previews) {
  const title = route.homepage ? route.title : route.title + ' — ' + site.profile.name;
  const canonical = address(route.path);
  const meta = [
    '<!-- STATIC_ROUTE_META_BEGIN -->',
    '<link rel="canonical" href="' + escape(canonical) + '">',
    '<link rel="alternate" type="application/rss+xml" title="' + escape(site.profile.name) + ' 的筆記" href="' + escape(address('rss.xml')) + '">',
    '<meta property="og:title" content="' + escape(title) + '">',
    '<meta property="og:description" content="' + escape(route.description) + '">',
    '<meta property="og:type" content="' + (route.type ?? 'website') + '">',
    '<meta property="og:url" content="' + escape(canonical) + '">',
    '<meta property="og:site_name" content="' + escape(site.profile.name) + '">',
    '<meta property="og:locale" content="zh_TW">',
    '<meta property="og:image" content="' + escape(optionalImage) + '">',
    '<meta property="og:image:alt" content="Rich Huang 個人誌">',
  ];
  // Structured data uses only existing, public profile information.
  const person = {
    '@type': 'Person', '@id': address('about/') + '#person',
    name: site.profile.name, url: address('about/')
  };
  let structured;
  if (route.homepage) {
    structured = {
      '@context': 'https://schema.org', '@type': 'WebSite',
      '@id': address() + '#website', url: address(), name: site.profile.name,
      description: site.profile.intro, inLanguage: 'zh-TW', publisher: person
    };
  } else if (route.path === 'about/') {
    structured = {
      '@context': 'https://schema.org', '@type': 'ProfilePage',
      url: canonical, name: route.title, description: route.description,
      inLanguage: 'zh-TW', mainEntity: person
    };
  }
  if (structured) {
    const json = JSON.stringify(structured).replace(/</g, '\\u003c');
    meta.push('<script type="application/ld+json">' + json + '</script>');
  }
  if (body.includes('class="katex')) meta.push('<link rel="stylesheet" id="profile-katex" href="' + escape(prefix + 'vendor/katex/katex.min.css') + '">');
  if (route.noindex) meta.push('<meta name="robots" content="noindex,follow">');
  if (route.type === 'article') {
    if (route.date) meta.push('<meta property="article:published_time" content="' + escape(route.date) + '">');
    if (route.updated) meta.push('<meta property="article:modified_time" content="' + escape(route.updated) + '">');
  }
  meta.push('<!-- STATIC_ROUTE_META_END -->');
  const document = shell.replace(/<title>[\s\S]*?<\/title>/, () => '<title>' + escape(title) + '</title>')
    .replace(/(<meta name="description" content=")[^"]*(" ?\/?\s*>)/, (_, lead, tail) => lead + escape(route.description) + tail)
    .replace('</head>', () => '  ' + meta.join('\n  ') + '\n</head>')
    .replace(appMarker, (_, opening, errorStart) => opening + body + '</div>\n  ' + errorStart);
  await writeFile(fileOf(route.path), document);
  if (route.notFound) await writeFile(resolve(root, '404.html'), document);
}
await copyFile(new URL('../CNAME', import.meta.url), resolve(root, 'CNAME'));
await writeFile(resolve(root, '.nojekyll'), '');
const entries = routes.filter(route => !route.noindex).map(route =>
  '  <url><loc>' + escape(address(route.path)) + '</loc>' +
  (route.updated || route.date ? '<lastmod>' + escape((route.updated ?? route.date).slice(0,10)) + '</lastmod>' : '') + '</url>');
await writeFile(resolve(root, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + entries.join('\n') + '\n</urlset>\n');
const rss = site.posts.map(post => {
  const url = escape(address('blog/' + post.slug + '/'));
  return '    <item><title>' + escape(post.title) + '</title><link>' + url +
    '</link><guid isPermaLink="true">' + url + '</guid><description>' + escape(post.summary) +
    '</description><pubDate>' + new Date(post.date).toUTCString() + '</pubDate><category>' +
    escape(post.category) + '</category></item>';
});
await writeFile(resolve(root, 'rss.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>\n' +
  '<title>' + escape(site.profile.name) + ' 的筆記</title><link>' + escape(address()) + '</link>' +
  '<description>' + escape(site.profile.intro) + '</description><language>zh-TW</language>' +
  '<atom:link rel="self" type="application/rss+xml" href="' + escape(address('rss.xml')) + '"/>\n' +
  rss.join('\n') + '\n</channel></rss>\n');
await writeFile(resolve(root, 'robots.txt'), 'User-agent: *\nAllow: ' + prefix + '\nSitemap: ' + address('sitemap.xml') + '\n');
const digest = createHash('sha256')
  .update(shell)
  .update(JSON.stringify(site))
  .update(JSON.stringify(previews.sort(([a], [b]) => a.path.localeCompare(b.path))))
  .digest('hex');
const version = /^[a-f0-9]{40}$/i.test(process.env.GITHUB_SHA ?? '') ? process.env.GITHUB_SHA : digest;
await writeFile(resolve(root, 'build-version.txt'), version + '\n');
await writeFile(resolve(root, 'profile-worker-release.js'), 'self.profileRelease = ' + JSON.stringify(version + '-' + digest.slice(0,16)) + ';\n');
console.log('Pre-rendered ' + routes.length + ' Blazor routes at ' + prefix + ' ; ' + site.posts.length + ' published article(s).');
