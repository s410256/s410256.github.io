import { cp, lstat, mkdir, mkdtemp, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { documentRoute, loadDocuments, loadGitHubCache, loadProfile, projectGitHub } from "./content-source.mjs";
import { renderDocument } from "./content-render.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const nodeModules = join(repo, "node_modules");
const isWithin = (parent, path) => {
  const candidate = relative(parent, path);
  return candidate !== "" && candidate !== ".." && !candidate.startsWith("../") &&
    !candidate.startsWith("..\\") && !isAbsolute(candidate);
};

async function writeJson(destination, data) {
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, JSON.stringify(data) + "\n", "utf8");
}

async function stageVendor(vendor) {
  const katexDir = join(vendor, "katex");
  const highlightDir = join(vendor, "highlight");
  await Promise.all([mkdir(katexDir, { recursive: true }), mkdir(highlightDir, { recursive: true })]);
  const copy = (source, destination) => cp(join(nodeModules, source), destination, { recursive: true });
  await Promise.all([
    copy("katex/dist/katex.min.css", join(katexDir, "katex.min.css")),
    copy("katex/dist/fonts", join(katexDir, "fonts")),
    copy("katex/LICENSE", join(katexDir, "LICENSE.txt")),
    copy("highlight.js/styles/github.min.css", join(highlightDir, "github.min.css")),
    copy("highlight.js/styles/github-dark.min.css", join(highlightDir, "github-dark.min.css")),
    copy("highlight.js/LICENSE", join(highlightDir, "LICENSE.txt")),
    copy("mermaid/dist/mermaid.min.js", join(vendor, "mermaid.min.js")),
    copy("mermaid/LICENSE", join(vendor, "mermaid.LICENSE.txt")),
  ]);
}

async function copyAsset(sourceRoot, stage, doc, name) {
  const buildRoot = join(sourceRoot, "Assets");
  const relativeParts = [doc.kind, doc.metadata.slug, name];
  const source = join(buildRoot, ...relativeParts);
  try {
    const realRoot = await realpath(buildRoot);
    const realAsset = await realpath(source);
    const data = await lstat(source);
    if (!data.isFile() || !isWithin(realRoot, realAsset) || !isWithin(await realpath(sourceRoot), realRoot)) {
      throw new Error("not a regular file inside Content/Assets");
    }
    const destination = join(stage, "assets", ...relativeParts);
    await mkdir(dirname(destination), { recursive: true });
    await cp(source, destination);
  } catch (error) {
    throw new Error(doc.file + ": image " + name + " not found in Content/Assets/" +
      doc.kind + "/" + doc.metadata.slug + " (" + error.message + ")");
  }
}

const searchable = (title, url, description, text, kind) => ({ title, url, description, text, kind });

export async function buildContent({
  source = process.env.CONTENT_SOURCE || join(repo, "Content"),
  wwwroot = process.env.CONTENT_WWWROOT || join(repo, "MyBlazorApp", "wwwroot"),
  vendor = true,
} = {}) {
  source = resolve(source);
  wwwroot = resolve(wwwroot);
  if (basename(wwwroot) !== "wwwroot" || isWithin(source, wwwroot) || isWithin(wwwroot, source)) {
    throw new Error("Output must be a separate build directory named wwwroot, outside the content-source tree.");
  }
  const [profile, allPosts, projects, pages, github] = await Promise.all([
    loadProfile(source), loadDocuments(source, "Blog", "blog"),
    loadDocuments(source, "Projects", "projects"), loadDocuments(source, "Pages", "pages"),
    loadGitHubCache(source),
  ]);
  const posts = allPosts.filter(doc => !doc.metadata.draft)
    .sort((a, b) => b.metadata.date.localeCompare(a.metadata.date) || a.metadata.slug.localeCompare(b.metadata.slug));
  projects.sort((a, b) => a.metadata.order - b.metadata.order || a.metadata.slug.localeCompare(b.metadata.slug));
  const catalogue = { profile, posts: [], projects: [], pages: [] };
  const search = [
    searchable(profile.name, "./", profile.intro, profile.subtitle, "home"),
  ];

  await mkdir(wwwroot, { recursive: true });
  const stage = await mkdtemp(join(wwwroot, ".content-build-"));
  const stagedContent = join(stage, "content");
  try {
    for (const doc of [...posts, ...projects, ...pages]) {
      const rendered = renderDocument(doc);
      const { html, headings, hasMermaid } = rendered;
      const { slug } = doc.metadata;
      const url = documentRoute(doc.kind, slug);
      await writeJson(join(stagedContent, "docs", doc.kind, slug + ".json"), { html, headings, hasMermaid });
      for (const name of rendered.assets) await copyAsset(source, stagedContent, doc, name);
      if (doc.kind === "blog") {
        const { draft: _draft, ...metadata } = doc.metadata;
        catalogue.posts.push({ ...metadata, readTime: rendered.readTime });
        search.push(searchable(metadata.title, url, metadata.summary,
          [metadata.category, ...metadata.tags, rendered.text].join(" "), "blog"));
      } else if (doc.kind === "projects") {
        const { order: _order, ...metadata } = doc.metadata;
        const extra = projectGitHub(metadata.url, github);
        catalogue.projects.push({ ...metadata, ...(extra ? { github: extra } : {}) });
        search.push(searchable(metadata.name, url, metadata.description,
          [metadata.status, metadata.category, extra?.language ?? "", rendered.text].join(" "), "project"));
      } else {
        const metadata = doc.metadata;
        catalogue.pages.push(metadata);
        search.push(searchable(metadata.title, url, metadata.summary, rendered.text, "page"));
      }
    }
    await writeJson(join(stagedContent, "site.json"), catalogue);
    await writeJson(join(stagedContent, "search.json"), search);
    if (vendor) await stageVendor(join(stage, "vendor"));
    // Build-owned dirs are replaced after validation so old drafts and stale assets cannot survive.
    for (const folder of vendor ? ["content", "vendor"] : ["content"]) {
      const target = join(wwwroot, folder);
      if (!isWithin(wwwroot, target)) throw new Error("Refusing to replace an invalid output path.");
      await rm(target, { recursive: true, force: true });
      await rename(join(stage, folder), target);
    }
  } finally {
    if (isWithin(wwwroot, stage)) await rm(stage, { recursive: true, force: true });
  }
  return { posts: posts.length, drafts: allPosts.length - posts.length, projects: projects.length, pages: pages.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { posts, drafts, projects, pages } = await buildContent();
    console.log(`[content] ${posts} published posts, ${drafts} excluded drafts, ${projects} projects, ${pages} profile pages.`);
  } catch (error) {
    console.error(`[content] ${error.message}`);
    process.exitCode = 1;
  }
}
