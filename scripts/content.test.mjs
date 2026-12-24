import assert from "node:assert/strict";
import { test } from "node:test";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildContent } from "./content-build.mjs";
import { renderDocument } from "./content-render.mjs";

const article = [
  "---", "slug: integration-article", "title: 驗收文章，不發布", "category: 測試",
  "summary: 驗收摘要", "draft: false", "date: 2026-12-01",
  "updated: 2026-12-02", "tags: [測試, 排版]", "---", "",
  "## 內容", "", "內嵌公式 $x^2$ 與 [跳轉](#內容)。", "",
  "$$", "x^2 + y^2", "$$", "",
  "| 欄一 | 欄二 |", "| --- | --- |", "| 值一 | 值二 |", "",
  "```js", "const demo = 42;", "```", "",
  "```mermaid", "flowchart LR", "  A[開始] --> B[完成]", "```", "",
  "![圖示](assets/card.png)", "", "## 內容", "", "第二段落。",
].join("\n");

const draftKey = "私人草稿記號_測試不要發布";
const sampleImage = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9YwNIMkAAAAASUVORK5CYII=", "base64");
const contentRoot = fileURLToPath(new URL("../Content/", import.meta.url));
const json = async path => JSON.parse(await readFile(path, "utf8"));

async function fixture(t) {
  const workspace = await mkdtemp(join(tmpdir(), "rich-content-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const source = join(workspace, "Content");
  const wwwroot = join(workspace, "wwwroot");
  const file = join(source, "Blog", "integration-article.md");
  await cp(contentRoot, source, { recursive: true });
  // Build the test's own Blog corpus, regardless of the real publication queue.
  await rm(join(source, "Blog"), { recursive: true, force: true });
  await mkdir(join(source, "Blog"), { recursive: true });
  const image = join(source, "Assets", "blog", "integration-article");
  await mkdir(image, { recursive: true });
  await writeFile(join(image, "card.png"), sampleImage);
  return { source, wwwroot, file, vendor: false, content: join(wwwroot, "content") };
}

test("published Markdown renders; draft, its search data and stale assets do not survive a rebuild", async t => {
  const f = await fixture(t);
  await writeFile(f.file, article);
  await writeFile(join(f.source, "Blog", "explicit-draft.md"),
    article.replace("integration-article", "explicit-draft").replace("draft: false", "draft: true") + draftKey);

  const result = await buildContent(f);
  assert.equal(result.posts, 1);
  assert.equal(result.drafts, 1);
  const data = await json(join(f.content, "site.json"));
  assert.deepEqual(data.posts.map(p => p.slug), ["integration-article"]);
  assert.deepEqual(data.posts[0].tags, ["測試", "排版"]);
  assert.equal(data.posts[0].readTime, "1 分鐘");
  assert.equal(data.posts[0].updated, "2026-12-02");
  assert(!Object.hasOwn(data.posts[0], "draft"));
  const articleFile = join(f.content, "docs", "blog", "integration-article.json");
  const actual = await json(articleFile);
  assert.deepEqual(actual.headings.map(h => h.id), ["內容", "內容-2"]);
  assert.match(actual.html, /class="katex"/);
  assert.match(actual.html, /class="katex-display"/);
  assert.match(actual.html, /<math\b/);
  assert.match(actual.html, /class="table-scroll" tabindex="0"/);
  assert.match(actual.html, /hljs-keyword/);
  assert.match(actual.html, /<pre tabindex="0"><code class="hljs language-js">/);
  assert.match(actual.html, /class="language-mermaid" data-mermaid="true"/);
  assert.match(actual.html, /blog\/integration-article\/#(?:內容|%E5%85%A7%E5%AE%B9)/);
  assert.equal(actual.hasMermaid, true);
  const asset = join(f.content, "assets", "blog", "integration-article", "card.png");
  assert.deepEqual(await readFile(asset), sampleImage);
  assert((await json(join(f.content, "search.json")))
    .some(hit => hit.url === "blog/integration-article/" && hit.text.includes("第二段落")));
  assert(!JSON.stringify(await json(join(f.content, "search.json"))).includes(draftKey));
  assert.deepEqual(await readdir(join(f.content, "docs", "blog")), ["integration-article.json"]);

  await writeFile(f.file, article.replace("draft: false", "draft: true") + draftKey);
  await buildContent(f);
  assert.deepEqual((await json(join(f.content, "site.json"))).posts, []);
  assert(!(await json(join(f.content, "search.json"))).some(hit => hit.kind === "blog"));
  await assert.rejects(readFile(articleFile), { code: "ENOENT" });
  await assert.rejects(readFile(asset), { code: "ENOENT" });
});

test("errors identify source, invalid metadata date, duplicate slug, reserved path and absent draft flag", async t => {
  const f = await fixture(t);
  await writeFile(f.file, article.replace("2026-12-01", "2026-02-30"));
  await assert.rejects(buildContent(f), /integration-article\.md: date is not a valid YYYY-MM-DD date/);

  await writeFile(f.file, article.replace("draft: false\n", ""));
  await assert.rejects(buildContent(f), /integration-article\.md: draft must explicitly be true or false/);

  await writeFile(f.file, article.replace("slug: integration-article", "slug: archive"));
  await assert.rejects(buildContent(f), /integration-article\.md: slug "archive" is reserved/);

  await writeFile(f.file, article);
  await writeFile(join(f.source, "Blog", "duplicate.md"), article);
  await assert.rejects(buildContent(f), /duplicate blog slug "integration-article"/);
});

test("raw HTML is text, unknown fences are escaped, sole page H1 is enforced", () => {
  const doc = {
    file: "fixture.md", kind: "blog", metadata: { slug: "fixture" },
    markdown: "## heading\n\n<strong>plain text</strong>\n\n```unknown\n<b>tag</b>\n```",
  };
  const actual = renderDocument(doc);
  assert.match(actual.html, /&lt;strong&gt;plain text&lt;\/strong&gt;/);
  assert.match(actual.html, /&lt;b&gt;tag&lt;\/b&gt;/);
  assert(!actual.html.includes("<strong>"));
  assert.throws(() => renderDocument({ ...doc, markdown: "# Duplicate page title" }), /sole|only level-one/);
});

test("curated GitHub cache is optional and no network request is necessary", async t => {
  const f = await fixture(t);
  const cache = join(f.source, "github-cache.json");
  await writeFile(cache, JSON.stringify({
    "s410256/rich-template-1.21.1": { language: "Java", updated: "2026-12-01", stars: 0 },
  }));
  await buildContent(f);
  let site = await json(join(f.content, "site.json"));
  const template = () => site.projects.find(item => item.slug === "minecraft-template");
  assert.deepEqual(template().github, { language: "Java", updated: "2026-12-01", stars: 0 });
  await rm(cache);
  await buildContent(f);
  site = await json(join(f.content, "site.json"));
  assert.equal(template().github, undefined);
  assert.ok(site.projects.some(project => project.slug === "minecraft-template"));
});

test("empty blog indexes are excluded until published content exists", async t => {
  const f = await fixture(t);
  const { publicRoutes } = await import("./site-routes.mjs");
  await buildContent(f);
  let routes = publicRoutes(await json(join(f.content, "site.json")));
  const isBlogIndex = route => ["blog/","blog/tags/","blog/categories/","blog/archive/"].includes(route.path);
  assert.ok(routes.filter(isBlogIndex).every(route => route.noindex));
  await writeFile(f.file, article);
  await buildContent(f);
  routes = publicRoutes(await json(join(f.content, "site.json")));
  assert.ok(routes.filter(isBlogIndex).every(route => !route.noindex));
});
