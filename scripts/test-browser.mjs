import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { servePreview } from './preview-serve.mjs';

const root=resolve(process.argv[2] ?? 'publish/wwwroot');
const base=new URL(process.env.SITE_URL ?? 'https://www.richhuang.dev/').pathname;
const fixture=process.env.FIXTURE_ARTICLE || '';
const out=process.env.SCREENSHOT_DIR;
if (out) await mkdir(out,{recursive:true});
const server=await servePreview(root,base);
const url=route=>server.origin+base+route;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const errors=[];
const title=async(page,text)=>page.getByRole('heading',{level:1,name:new RegExp(text)}).waitFor({timeout:25000});
const widthCheck=async page=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Horizontal page overflow at '+page.url());
const ready=async page=>page.waitForFunction(()=>navigator.serviceWorker.controller,{timeout:25000});
const routeOf=async page=>new URL(page.url()).pathname;
try {
  for (const [name,width,height] of [['desktop',1440,1000],['phone',390,844],['narrow',320,760]]) {
    const context=await browser.newContext({viewport:{width,height},colorScheme:'dark',reducedMotion:'reduce'});
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url(''));
    await title(page,'Rich Huang');
    await ready(page);
    await widthCheck(page);
    if (width === 1440) {
      await page.locator('.skip').focus();
      await page.keyboard.press('Enter');
      assert.ok(await page.evaluate(()=>document.activeElement?.id==='main-content'));
    }
    await page.locator('#theme-preference').selectOption('light');
    await page.reload();
    await title(page,'Rich Huang');
    await page.waitForFunction(()=>document.documentElement.dataset.theme==='light' &&
      document.querySelector('#theme-preference')?.value==='light');
    if(out && name==='desktop') await page.screenshot({path:resolve(out,'profile-v2-desktop.png'),fullPage:true});
    if(out && name==='phone') await page.screenshot({path:resolve(out,'profile-v2-phone.png'),fullPage:true});
    await page.goto(url('search/'));
    await page.getByRole('searchbox',{name:'關鍵字'}).fill(fixture?'版面測試':'Minecraft');
    await page.getByRole('button',{name:'搜尋',exact:true}).click();
    const target=fixture?'版面測試':'Minecraft 專案模板';
    const hit=page.getByRole('link',{name:new RegExp(target)}).first();
    await hit.waitFor({timeout:10000});
    await hit.click();
    await title(page,target);
    await widthCheck(page);
    if(fixture) {
      assert.equal(await routeOf(page),base+'blog/'+fixture+'/');
      await page.locator('.mermaid-graphic svg').waitFor({timeout:15000});
      assert.ok(await page.locator('.katex math').count());
      assert.ok(await page.locator('pre .hljs-keyword').count());
      assert.ok(await page.locator('.table-scroll table').count());
      assert.ok(await page.locator('.document-body img').first().evaluate(img=>img.complete && img.naturalWidth>0));
      assert.ok(await page.getByRole('heading',{name:'延伸閱讀'}).isVisible());
      if(width<790) await page.locator('.article-index-mobile summary').click();
      const toc=width<790?page.locator('.article-index-mobile'):page.locator('.article-index');
      await toc.getByRole('link',{name:'第二段落'}).click();
      await page.waitForFunction(()=>decodeURIComponent(location.hash)==='#第二段落');
      if(out && name==='phone') await page.screenshot({path:resolve(out,'profile-v2-markdown-phone.png'),fullPage:true});
      if(out && name==='desktop') await page.screenshot({path:resolve(out,'profile-v2-markdown-desktop.png'),fullPage:true});
      await page.goto(url('blog/tags/'));
      await page.getByRole('link',{name:/測試/}).first().click();
      await page.getByRole('link',{name:/版面測試/}).first().waitFor();
      await page.goto(url('blog/categories/'));
      await page.getByRole('link',{name:/開發驗收/}).first().click();
      await page.getByRole('link',{name:/版面測試/}).first().waitFor();
      await page.goto(url('blog/archive/'));
      await page.getByRole('heading',{name:'2026',exact:true}).waitFor();
    } else {
      await page.goto(url('blog/'));
      await page.getByText('目前沒有已公開的文章。',{exact:true}).first().waitFor();
      const miss=await page.request.get(url('blog/a-check-that-can-fail/'));
      assert.equal(miss.status(),404,'Old draft URL must not resolve');
    }
    if(process.env.AXE_JS && name==='phone') {
      for (const route of ['', 'search/', fixture?'blog/'+fixture+'/':'projects/']) {
        await page.goto(url(route));
        await page.locator('main h1').waitFor();
        await page.addScriptTag({path:process.env.AXE_JS});
        const findings=await page.evaluate(async ()=>(await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations
          .map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target)})));
        assert.deepEqual(findings,[],route+' accessibility findings');
      }
    }
    console.log('Browser '+name+': theme, search, paths, responsive'+(fixture?', tags, categories, archive, code, tables, images, LaTeX, Mermaid, TOC, related':' and public draft exclusion'));
    await context.close();
  }

  const context=await browser.newContext();
  const page=await context.newPage();
  await page.goto(url(''));
  await title(page,'Rich Huang');
  await ready(page);
  const cdp=await context.newCDPSession(page);
  const install=await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(install.installabilityErrors,[]);
  const article=fixture?'blog/'+fixture+'/':'projects/minecraft-template/';
  const docPath=fixture?'content/docs/blog/'+fixture+'.json':'content/docs/projects/minecraft-template.json';
  await page.goto(url(article));
  await title(page,fixture?'版面測試':'Minecraft 專案模板');
  await page.waitForFunction(async item=>Boolean(await caches.match(new URL(item,document.baseURI))),docPath);
  await context.setOffline(true);
  assert.equal((await page.reload()).status(),200);
  await title(page,fixture?'版面測試':'Minecraft 專案模板');
  const fallback=await page.goto(url('blog/unvisited-article/'));
  assert.equal(fallback.status(),503);
  await title(page,'目前離線');
  await context.setOffline(false);
  assert.deepEqual(errors,[]);
  if (process.env.VERIFY_WORKER_UPDATE==='yes') {
    const workerRelease=resolve(root,'profile-worker-release.js');
    const original=await readFile(workerRelease,'utf8');
    try {
      await page.goto(url(''));
      await ready(page);
      const cacheBefore=await page.evaluate(()=>caches.keys());
      await writeFile(workerRelease, 'self.profileRelease = "browser-verification-next";\n');
      await page.evaluate(async ()=>(await navigator.serviceWorker.getRegistration()).update());
      await page.waitForFunction(async ()=>Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
      const successor=await context.newPage();
      await page.close();
      await successor.goto(url(''));
      await title(successor,'Rich Huang');
      await successor.waitForFunction(async prev => {
        const current=await caches.keys();
        return current.some(k=>k.includes('browser-verification-next')) && prev.every(k=>!current.includes(k));
      }, cacheBefore);
    } finally { await writeFile(workerRelease,original); }
  }
  await context.close();
  console.log('PWA: Chromium installability passes; read page reloads offline; uncached page returns clear HTTP 503; '+(process.env.VERIFY_WORKER_UPDATE==='yes'?'worker update swaps caches after closing old tabs.':'worker update not requested.'));
} finally { await browser.close(); await server.close(); }
