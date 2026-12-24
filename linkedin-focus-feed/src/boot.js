// Runs as the page starts loading, before LinkedIn draws anything. If Focus
// mode is on, it paints a placeholder in Focus mode's colours so the switch
// from LinkedIn's page to the reader isn't a flash of white. content.js
// removes it as soon as the reader is up (or decides not to open).
(function () {
  "use strict";

  const ext = typeof browser !== "undefined" ? browser : chrome;
  // Same rule as isMainFeed() in content.js.
  if (!/^\/(feed(\/[\w-]+)?\/?)?$/.test(location.pathname)) return;

  const show = (stored) => {
    if (!stored.enabled || !stored.readerMode || document.getElementById("lff-boot")) return;
    const style = document.createElement("style");
    style.id = "lff-boot";
    // Matches the reader's rail and column (reader-styles.js).
    style.textContent = `
html::before {
  content: ""; position: fixed; inset: 0; z-index: 2147483645;
  background: linear-gradient(to right, #12372f 320px, #ffffff 320px);
}
html::after {
  content: "LinkedIn Focus Mode"; position: fixed; top: 24px; left: 24px; z-index: 2147483645;
  color: #e4f1ec; font: 700 20px/1.2 "Avenir Next", "Segoe UI Variable Text", "Segoe UI", "Noto Sans", sans-serif;
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  html::before { background: linear-gradient(to right, #0c2620 320px, #131917 320px); }
}
@media (max-width: 860px) {
  html::before { background: linear-gradient(to bottom, #12372f 64px, #ffffff 64px); }
  html::after { top: 12px; left: 16px; }
}
@media (max-width: 860px) and (prefers-color-scheme: dark) {
  html::before { background: linear-gradient(to bottom, #0c2620 64px, #131917 64px); }
}`;
    document.documentElement.append(style);
    // Safety net: never leave the page covered if the reader fails to start.
    setTimeout(() => style.remove(), 15000);
  };

  const defaults = { enabled: true, readerMode: false };
  if (typeof browser !== "undefined") ext.storage.sync.get(defaults).then(show, () => {});
  else ext.storage.sync.get(defaults, show);
})();
