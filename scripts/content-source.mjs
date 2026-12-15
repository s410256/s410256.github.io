import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { parseDocument } from "yaml";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const localRoute = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)+$/;
const isRecord = value => !!value && typeof value === "object" && !Array.isArray(value);

const fail = (file, problem) => { throw new Error(`${file}: ${problem}`); };

function string(data, key, file) {
  const value = data[key];
  if (typeof value !== "string" || !value.trim()) fail(file, `${key} must be a non-empty string`);
  return value.trim();
}

function httpUrl(value, file, field) {
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new Error();
    return url.href;
  } catch {
    fail(file, `${field} must be an HTTP(S) URL without credentials`);
  }
}

export function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function date(data, key, file, required = false) {
  const value = data[key];
  if (value === null || value === undefined) {
    if (required) fail(file, `${key} is required for published articles (YYYY-MM-DD)`);
    return null;
  }
  if (!validDate(value)) fail(file, `${key} is not a valid YYYY-MM-DD date`);
  return value;
}

function tags(data, file) {
  if (!Array.isArray(data.tags)) fail(file, "tags must be an array of strings (an empty array is allowed)");
  const result = [];
  const seen = new Set();
  for (const tag of data.tags) {
    if (typeof tag !== "string" || !tag.trim()) fail(file, "tags must contain only non-empty strings");
    const trimmed = tag.trim().normalize("NFC");
    const identity = trimmed.normalize("NFKC").toLocaleLowerCase();
    if (seen.has(identity)) fail(file, `duplicate tag: ${trimmed}`);
    seen.add(identity);
    result.push(trimmed);
  }
  return result;
}

export function splitDocument(source, file) {
  const input = source.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const front = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(input);
  if (!front) fail(file, "expected YAML front matter between opening and closing --- lines");
  const document = parseDocument(front[1], { schema: "core", uniqueKeys: true, strict: true });
  if (document.errors.length) fail(file, document.errors[0].message);
  let metadata;
  try { metadata = document.toJS({ maxAliasCount: 0 }); }
  catch (error) { fail(file, error.message); }
  if (!isRecord(metadata)) fail(file, "front matter must be a YAML object");
  const markdown = input.slice(front[0].length).trim();
  if (!markdown) fail(file, "Markdown body is required");
  return { metadata, markdown };
}

export async function loadDocuments(sourceRoot, directory, kind) {
  const source = join(sourceRoot, directory);
  const files = (await readdir(source, { withFileTypes: true }))
    .filter(value => value.isFile() && value.name.endsWith(".md"))
    .map(value => value.name).sort();
  const seen = new Map();
  const docs = [];
  for (const filename of files) {
    const file = join(source, filename);
    const { metadata, markdown } = splitDocument(await readFile(file, "utf8"), file);
    const slug = string(metadata, "slug", file);
    if (!slugPattern.test(slug)) fail(file, "slug must contain lowercase ASCII words separated by hyphens");
    if (seen.has(slug)) fail(file, `duplicate ${kind} slug "${slug}" (also in ${seen.get(slug)})`);
    seen.set(slug, filename);
    const common = { slug };
    if (kind === "blog") {
      if (typeof metadata.draft !== "boolean") fail(file, "draft must explicitly be true or false");
      const published = date(metadata, "date", file, !metadata.draft);
      const updated = date(metadata, "updated", file);
      if (published && updated && updated < published) fail(file, "updated cannot precede date");
      Object.assign(common, {
        title: string(metadata, "title", file), category: string(metadata, "category", file),
        summary: string(metadata, "summary", file), tags: tags(metadata, file),
        draft: metadata.draft, date: published, updated,
      });
      // Fixed index routes take precedence over content routes.
      if (["tags", "categories", "archive"].includes(slug)) fail(file, `slug "${slug}" is reserved`);
    } else if (kind === "projects") {
      const url = metadata.url == null ? null : httpUrl(string(metadata, "url", file), file, "url");
      const order = metadata.order ?? Number.MAX_SAFE_INTEGER;
      if (!Number.isSafeInteger(order) || order < 0) fail(file, "order must be a non-negative integer");
      const entries = metadata.links ?? [];
      if (!Array.isArray(entries)) fail(file, "links must be an array of { title, url }");
      const seenLinks = new Set();
      const links = entries.map((item, index) => {
        const here = file + " links[" + index + "]";
        if (!isRecord(item)) fail(here, "link must be an object");
        const title = string(item, "title", here);
        const link = httpUrl(string(item, "url", here), here, "url");
        if (seenLinks.has(link)) fail(here, "duplicate link URL");
        seenLinks.add(link);
        return { title, url: link };
      });
      Object.assign(common, {
        name: string(metadata, "name", file), description: string(metadata, "description", file),
        status: string(metadata, "status", file), category: string(metadata, "category", file), url, links, order,
      });
    } else {
      Object.assign(common, { title: string(metadata, "title", file), summary: string(metadata, "summary", file) });
    }
    docs.push({ kind, file, markdown, metadata: common });
  }
  return docs;
}

export async function loadProfile(sourceRoot) {
  const file = join(sourceRoot, "profile.json");
  let data;
  try { data = JSON.parse(await readFile(file, "utf8")); }
  catch (error) { fail(file, error.message); }
  if (!isRecord(data)) fail(file, "profile must be a JSON object");
  if (!Array.isArray(data.navigation)) fail(file, "navigation must be an array");
  const seen = new Set();
  return {
    name: string(data, "name", file),
    subtitle: string(data, "subtitle", file),
    intro: string(data, "intro", file),
    githubUrl: httpUrl(string(data, "githubUrl", file), file, "githubUrl"),
    navigation: data.navigation.map((item, index) => {
      const here = `${file} navigation[${index}]`;
      if (!isRecord(item)) fail(here, "navigation item must be an object");
      const title = string(item, "title", here);
      const url = string(item, "url", here);
      if (!localRoute.test(url) || seen.has(url)) fail(here, "navigation URL must be unique and relative (for example blog/)");
      seen.add(url);
      return { title, url };
    }),
  };
}

export async function loadGitHubCache(sourceRoot) {
  const file = join(sourceRoot, "github-cache.json");
  try {
    const data = JSON.parse(await readFile(file, "utf8"));
    if (!isRecord(data)) throw new Error("expected an object keyed by repository");
    return data;
  } catch (error) {
    if (error.code !== "ENOENT") console.warn(`[content] Ignoring invalid GitHub cache: ${error.message}`);
    return {};
  }
}

export function projectGitHub(url, cache) {
  if (!url) return null;
  const match = /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/?$/.exec(url);
  if (!match) return null;
  const repo = match[1];
  const data = cache[url] ?? cache[`https://github.com/${repo}`] ?? cache[repo];
  if (!isRecord(data)) return null;
  const language = typeof data.language === "string" ? data.language.trim().slice(0, 64) : null;
  const updated = typeof data.updated === "string" && validDate(data.updated.slice(0, 10)) ? data.updated.slice(0, 10) : null;
  const stars = Number.isSafeInteger(data.stars) && data.stars >= 0 ? data.stars : null;
  return language || updated || stars !== null ? { language, updated, stars } : null;
}

export function documentRoute(kind, slug) {
  return kind === "pages" ? `${slug}/` : `${kind}/${slug}/`;
}
