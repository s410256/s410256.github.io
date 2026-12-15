(() => {
  "use strict";

  const key = "rich-profile-theme";
  const supported = new Set(["system", "light", "dark"]);
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  let preference = "system";
  try {
    const remembered = localStorage.getItem(key);
    if (supported.has(remembered)) preference = remembered;
  } catch { /* The system theme works even when storage is unavailable. */ }

  function apply() {
    const root = document.documentElement;
    if (preference === "system") delete root.dataset.theme;
    else root.dataset.theme = preference;
    const resolved = preference === "system" ? (media.matches ? "dark" : "light") : preference;
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      "content", resolved === "dark" ? "#181d19" : "#f6f5ef");
    window.dispatchEvent(new CustomEvent("profile-theme-changed", { detail: { resolved } }));
  }

  function syncControl() {
    const control = document.getElementById("theme-preference");
    if (control && control.value !== preference) control.value = preference;
  }

  apply();

  document.addEventListener("change", (event) => {
    if (event.target.id !== "theme-preference" || !supported.has(event.target.value)) return;
    preference = event.target.value;
    try { localStorage.setItem(key, preference); } catch { /* session only */ }
    apply();
  });
  media.addEventListener("change", () => {
    if (preference === "system") apply();
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== key) return;
    preference = supported.has(event.newValue) ? event.newValue : "system";
    syncControl();
    apply();
  });

  function watchControl() {
    syncControl();
    new MutationObserver(syncControl).observe(document.getElementById("app") ?? document.body, {
      childList: true, subtree: true
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watchControl);
  else watchControl();
})();
