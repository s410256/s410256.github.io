(() => {
  "use strict";
  let mermaidPromise, serial = 0;
  const pending = new WeakSet();

  function getMermaid() {
    mermaidPromise ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = new URL("vendor/mermaid.min.js", document.baseURI).href;
      script.onload = () => {
        try {
          if (!window.mermaid?.render) throw new Error("Missing Mermaid");
          window.mermaid.initialize({
            startOnLoad: false, securityLevel: "strict", htmlLabels: false,
            flowchart: { htmlLabels: false }, theme: "neutral", suppressErrorRendering: true,
            maxTextSize: 16000, maxEdges: 300,
            secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize", "maxEdges",
              "suppressErrorRendering", "themeCSS", "htmlLabels", "flowchart"],
          });
          resolve(window.mermaid);
        } catch (error) { script.remove(); reject(error); }
      };
      script.onerror = () => { script.remove(); reject(new Error("Missing Mermaid")); };
      document.head.append(script);
    }).catch(error => { mermaidPromise = undefined; throw error; });
    return mermaidPromise;
  }

  // Mermaid strict mode sanitizes output. Keep this contract narrow: diagrams never
  // require external resources, HTML labels, animation, script, or event attributes.
  const externalCss = text => /@import/i.test(text) ||
    [...text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)]
      .some(match => !(match[1] ?? match[2] ?? match[3]).trim().startsWith("#"));
  function safeSvg(text) {
    const svg = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
    if (svg.namespaceURI !== "http://www.w3.org/2000/svg" || svg.localName !== "svg")
      throw new Error("Invalid diagram output");
    svg.querySelectorAll("script, foreignObject, iframe, object, embed, image, animate, animateMotion, animateTransform, set, discard")
      .forEach(node => node.remove());
    svg.querySelectorAll("style").forEach(node => { if (externalCss(node.textContent)) node.remove(); });
    for (const element of [svg, ...svg.querySelectorAll("*")]) {
      for (const attribute of [...element.attributes]) {
        const name = attribute.localName.toLowerCase();
        if (name.startsWith("on") || (name === "href" && !attribute.value.startsWith("#"))
            || externalCss(attribute.value)) element.removeAttributeNode(attribute);
      }
    }
    return document.importNode(svg, true);
  }

  async function oneDiagram(code) {
    const pre = code.parentElement;
    if (pending.has(pre) || pre.closest(".mermaid-figure") || !pre.isConnected) return;
    pending.add(pre);
    try {
      const source = code.textContent.trim();
      if (!source || source.length > 16000 || /^---(?:\r?\n|$)/.test(source) || /%%\s*\{/.test(source))
        throw new Error("Diagram-local configuration is disabled");
      const mermaid = await getMermaid();
      const { svg } = await mermaid.render("profile-diagram-" + ++serial, source);
      if (!pre.isConnected) return;
      const image = safeSvg(svg);
      if (!image.hasAttribute("aria-label") && !image.hasAttribute("aria-labelledby"))
        image.setAttribute("aria-label", "文章圖表");
      image.setAttribute("role", "img");
      // Preserve diagram labels on narrow screens; the surrounding region can scroll.
      const width = Number(image.getAttribute("viewBox")?.trim().split(/[,\s]+/)[2]);
      if (Number.isFinite(width) && width > 0) image.setAttribute("width", String(Math.ceil(Math.min(width, 2400))));
      const figure = document.createElement("figure");
      figure.className = "mermaid-figure";
      const output = document.createElement("div");
      output.className = "mermaid-graphic";
      output.tabIndex = 0;
      output.append(image);
      const original = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "圖表原始文字";
      original.append(summary);
      if (pre.nextElementSibling?.classList.contains("mermaid-notice")) pre.nextElementSibling.remove();
      pre.replaceWith(figure);
      original.append(pre);
      figure.append(output, original);
      // Do not execute Mermaid's optional bindFunctions callback.
    } catch {
      if (pre.isConnected && !pre.nextElementSibling?.classList.contains("mermaid-notice")) {
        const note = document.createElement("p");
        note.className = "mermaid-notice";
        note.textContent = "暫時無法顯示圖表，仍可閱讀上方的原始文字。";
        pre.after(note);
      }
    } finally { pending.delete(pre); }
  }

  function prepareMarkdown() {
    if (!document.getElementById("profile-katex") && document.querySelector(".katex")) {
      const style = document.createElement("link");
      style.id = "profile-katex";
      style.rel = "stylesheet";
      style.href = new URL("vendor/katex/katex.min.css", document.baseURI).href;
      document.head.append(style);
    }
    for (const table of document.querySelectorAll(".article table")) {
      if (table.parentElement.classList.contains("table-scroll")) continue;
      const wrapper = document.createElement("div");
      wrapper.className = "table-scroll";
      wrapper.tabIndex = 0;
      wrapper.setAttribute("role", "region");
      wrapper.setAttribute("aria-label", "表格");
      table.replaceWith(wrapper);
      wrapper.append(table);
    }
    for (const code of document.querySelectorAll(".article pre")) code.tabIndex = 0;
  }
  async function renderDiagrams() {
    prepareMarkdown();
    if (window.__profilePrerender) return;
    for (const code of document.querySelectorAll("pre > code.language-mermaid")) await oneDiagram(code);
  }
  function focusDocument(element) {
    if (!element || !location.hash) return;
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); }
    catch { return; }
    const target = document.getElementById(id);
    if (!target || !element.contains(target)) return;
    if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ behavior: "instant", block: "start" });
  }

  let lastRoute = "";
  function recordRoute() {
    const worker = navigator.serviceWorker?.controller;
    if (!worker || location.pathname === lastRoute || !document.querySelector("#app main h1")) return;
    lastRoute = location.pathname;
    worker.postMessage({ type: "PROFILE_REMEMBER_ROUTE", url: location.href });
  }

  function boot() {
    if (!window.__profilePrerender && navigator.serviceWorker) {
      navigator.serviceWorker.register(new URL("service-worker.js", document.baseURI), { updateViaCache: "none" })
        .then(recordRoute).catch(() => { /* Hosting may forbid workers; browsing still works. */ });
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        lastRoute = "";
        recordRoute();
      });
      const root = document.getElementById("app");
      if (root) new MutationObserver(recordRoute).observe(root, { subtree: true, childList: true });
    }
    renderDiagrams();
  }

  // Use capture before Blazor's route handler. Return on the anchor also produces a
  // normal click. If JavaScript is disabled, the static anchor still has a real href.
  function skipToMain(event) {
    if (event.defaultPrevented || event.button !== 0 || event.altKey ||
        event.ctrlKey || event.metaKey || event.shiftKey || !event.target.closest?.("a.skip")) return;
    const main = document.getElementById("main-content");
    if (!main) return;
    event.preventDefault();
    event.stopPropagation();
    main.focus({ preventScroll: true });
    main.scrollIntoView({ block: "start", behavior: "instant" });
  }

  document.addEventListener("click", skipToMain, true);
  window.profileInteractivity = Object.freeze({ renderDiagrams, focusDocument });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
