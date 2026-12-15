import MarkdownIt from "markdown-it";
import { katex } from "@mdit/plugin-katex";
import hljs from "highlight.js";
import { documentRoute } from "./content-source.mjs";

const md = new MarkdownIt({ html: false, linkify: false, typographer: false });
md.use(katex, {
  trust: false,
  strict: "warn",
  throwOnError: true,
  output: "htmlAndMathml",
});

function permittedLink(url) {
  if (!url || url.startsWith("//") || url.includes("\\") || /[\u0000-\u001f\u007f]/.test(url)) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1];
  return !scheme || ["https", "http", "mailto"].includes(scheme.toLowerCase());
}

const markdownItLink = md.validateLink.bind(md);
md.validateLink = url => permittedLink(url) && markdownItLink(url);
const fallbackLink = md.renderer.rules.link_open ?? ((tokens, index, options, _env, self) =>
  self.renderToken(tokens, index, options));

md.renderer.rules.link_open = (tokens, index, options, env, self) => {
  const token = tokens[index];
  const href = token.attrGet("href");
  if (href?.startsWith("#")) token.attrSet("href", env.route + href);
  else if (href?.startsWith("/")) token.attrSet("href", href.slice(1));
  return fallbackLink(tokens, index, options, env, self);
};

const assetName = /^[a-z0-9][a-z0-9_.-]*\.(?:png|jpe?g|webp|gif|avif)$/i;
const fallbackImage = md.renderer.rules.image;
md.renderer.rules.image = (tokens, index, options, env, self) => {
  const token = tokens[index];
  const src = token.attrGet("src");
  const name = /^(?:\.\/)?assets\/([^/]+)$/.exec(src ?? "")?.[1];
  if (name && assetName.test(name)) {
    env.assets.add(name);
    token.attrSet("src", "content/assets/" + env.kind + "/" + env.slug + "/" + name);
  } else if (!src?.startsWith("https://")) {
    throw new Error(`Unsupported image URL "${src}". Use assets/filename.png or an HTTPS URL.`);
  }
  token.attrSet("loading", "lazy");
  token.attrSet("decoding", "async");
  return fallbackImage(tokens, index, options, env, self);
};

md.renderer.rules.table_open = () => '<div class="table-scroll" tabindex="0" role="region" aria-label="文章表格"><table>\n';
md.renderer.rules.table_close = () => '</table></div>\n';

const escape = md.utils.escapeHtml;
function code(content, language, env) {
  if (language === "mermaid") {
    env.hasMermaid = true;
    return '<pre class="mermaid-source" tabindex="0"><code class="language-mermaid" data-mermaid="true">' + escape(content) + '</code></pre>\n';
  }
  const known = /^[a-z\d+#.-]{1,25}$/.test(language) && hljs.getLanguage(language);
  const markup = known ? hljs.highlight(content, { language, ignoreIllegals: true }).value : escape(content);
  const classes = known ? ' class="hljs language-' + escape(language) + '"' : '';
  return '<pre tabindex="0"><code' + classes + '>' + markup + '</code></pre>\n';
}
md.renderer.rules.fence = (tokens, index, _options, env) => {
  const token = tokens[index];
  const language = token.info.trim().split(/\s+/, 1)[0].toLowerCase();
  return code(token.content, language, env);
};
md.renderer.rules.code_block = (tokens, index, _options, env) => code(tokens[index].content, "", env);

function plain(tokens) {
  return tokens.map(token => {
    if (token.children) return plain(token.children);
    if (["text", "text_special", "code_inline"].includes(token.type)) return token.content;
    return ["softbreak", "hardbreak"].includes(token.type) ? " " : "";
  }).join("");
}

const segmenter = new Intl.Segmenter("zh-TW", { granularity: "word" });
const headingBase = value => value.normalize("NFKC").toLowerCase()
  .replace(/[^\p{Letter}\p{Number}]+/gu, "-").replace(/^-+|-+$/g, "");

export function renderDocument(doc) {
  const env = {
    route: documentRoute(doc.kind, doc.metadata.slug),
    kind: doc.kind, slug: doc.metadata.slug, assets: new Set(),
    hasMermaid: false,
  };
  try {
    const tokens = md.parse(doc.markdown, env);
    const headings = [];
    const usedIds = new Set();
    const texts = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.type === "inline") texts.push(plain(token.children ?? []));
      if (token.type !== "heading_open") continue;
      const level = Number(token.tag[1]);
      if (level === 1) throw new Error("Use level-two (##) or smaller headings; the page title is the only level-one heading.");
      const title = plain(tokens[i + 1]?.children ?? []).trim();
      if (!title) throw new Error("Headings must have visible text.");
      const base = headingBase(title) || "section";
      let id = base;
      for (let count = 2; usedIds.has(id); count++) id = base + "-" + count;
      usedIds.add(id);
      token.attrSet("id", id);
      headings.push({ id, title, level });
    }
    const html = md.renderer.render(tokens, md.options, env);
    const text = texts.join(" ").replace(/\s+/g, " ").trim();
    const wordCount = Array.from(segmenter.segment(text)).filter(part => part.isWordLike).length;
    return {
      html, headings, hasMermaid: env.hasMermaid, text,
      readTime: Math.max(1, Math.ceil(wordCount / 220)) + " 分鐘",
      assets: [...env.assets],
    };
  } catch (error) {
    throw new Error(doc.file + ": " + error.message, { cause: error });
  }
}
