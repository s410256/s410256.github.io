import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { publicRoutes } from './site-routes.mjs';
import { servePreview } from './preview-serve.mjs';

const root=resolve(process.argv[2] || 'publish/wwwroot');
const siteUrl=new URL(process.env.SITE_URL || 'https://www.richhuang.dev/');
const read=path=>readFile(resolve(root,path),'utf8');
const site=JSON.parse(await read('content/site.json'));
const index=JSON.parse(await read('content/search.json'));
const feed=await read('rss.xml'), sitemap=await read('sitemap.xml'), robots=await read('robots.txt');
const escape=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
assert.equal((feed.match(/<item>/g)??[]).length, site.posts.length);
assert.ok(robots.includes('Sitemap: '+new URL('sitemap.xml',siteUrl)));
assert.ok(site.posts.every(post=>!post.draft && post.date));
const bodyDocs = await readdir(resolve(root,'content/docs/blog')).catch(error=>error.code==='ENOENT'?[]:Promise.reject(error));
const publishedDocs = site.posts.map(post=>post.slug+'.json');
assert.deepEqual(bodyDocs.filter(name=>name.endsWith('.json')).sort(),publishedDocs.sort(),'Unexpected public article JSON');
// .NET may emit precompressed copies. An unpublished article must not appear in any encoding.
const allowedDocuments = new Set(publishedDocs.flatMap(name=>[name,name+'.br',name+'.gz']));
assert.ok(bodyDocs.every(name=>allowedDocuments.has(name)),'Unexpected public article file, including precompressed variants');
const searchablePosts=index.filter(row=>row.kind==='blog' || /^blog\/[^/]+\/?$/.test(row.url) &&
  !/^blog\/(?:tags|archive|categories)\/?$/.test(row.url));
assert.ok(site.posts.every(post=>searchablePosts.some(entry=>entry.url.replace(/^\//,'').replace(/\/$/,'')==='blog/'+post.slug)));
assert.ok(searchablePosts.every(row=>site.posts.some(post=>row.url.replace(/^\//,'').replace(/\/$/,'')==='blog/'+post.slug)));
const server=await servePreview(root,siteUrl.pathname);
try {
  for (const route of publicRoutes(site)) {
    const canonical=escape(new URL(route.path,siteUrl).href);
    const response=await fetch(server.origin+siteUrl.pathname+route.path);
    assert.equal(response.status,200,route.path);
    const document=await response.text();
    assert.ok(document.includes('<link rel="canonical" href="'+canonical+'">'),route.path+' canonical');
    assert.ok(document.includes('<meta property="og:url" content="'+canonical+'">'),route.path+' Open Graph');
    assert.ok(/<main\b[^>]*>[\s\S]*?<h1\b[^>]*>[^<]+/.test(document),route.path+' initial HTML without JS');
    assert.equal(sitemap.includes('<loc>'+canonical+'</loc>'),!route.noindex,route.path+' sitemap');
    assert.equal(document.includes('content="noindex,follow"'),!!route.noindex,route.path+' noindex');
    const descriptions = [...document.matchAll(/<meta name="description" content="([^"]+)"/g)];
    assert.equal(descriptions.length,1,route.path+' description');
    assert.equal(descriptions[0][1],escape(route.description),route.path+' description text');
    if (route.homepage || route.path === 'about/') {
      const schema = document.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      assert.ok(schema,route.path+' JSON-LD');
      const data = JSON.parse(schema[1]);
      assert.equal(data['@type'],route.homepage?'WebSite':'ProfilePage');
      assert.equal(data.url,new URL(route.path,siteUrl).href);
      assert.equal((route.homepage?data.publisher:data.mainEntity).name,site.profile.name);
    }
  }
  const missing=await fetch(server.origin+siteUrl.pathname+'unlisted-test-route');
  assert.equal(missing.status,404);
  assert.match(await missing.text(),/找不到/);
  for (const path of ['manifest.webmanifest','offline.html','service-worker.js','profile-worker-release.js','social-card.png']) {
    assert.equal((await fetch(server.origin+siteUrl.pathname+path)).status,200,path);
  }
  const manifest=JSON.parse(await read('manifest.webmanifest'));
  assert.ok(manifest.icons.some(icon=>icon.sizes==='192x192'));
  for(const icon of manifest.icons) assert.equal((await fetch(new URL(icon.src,server.origin+siteUrl.pathname))).status,200,icon.src);
} finally { await server.close(); }
console.log('Static HTTP, direct routes, HTML metadata, draft boundary and PWA assets checked.');
