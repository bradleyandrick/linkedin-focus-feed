(function () {
  "use strict";

  const Settings = globalThis.LFFSettings;
  const ext = Settings.ext();
  const LINKEDIN = ["https://www.linkedin.com/*"];
  let current = { ...Settings.DEFAULTS };
  const ITEMS = Object.fromEntries(Settings.SECTIONS.flatMap((sec) => sec.items).map((i) => [i.key, i]));
  const isInverted = (key) => !!(ITEMS[key] && ITEMS[key].invert);

  const $ = (sel) => document.querySelector(sel);
  const el = (tag, props = {}, children = []) => {
    const node = Object.assign(document.createElement(tag), props);
    for (const c of children) node.append(c);
    return node;
  };

  // --- Rendering -------------------------------------------------------------
  function renderToggle(item) {
    const input = el("input", { type: "checkbox" });
    input.dataset.key = item.key;
    const text = el("span", { className: "row-text" }, [el("span", { className: "row-label", textContent: item.label })]);
    if (item.hint) text.append(el("span", { className: "row-hint", textContent: item.hint }));
    const controls = [];
    controls.push(el("span", { className: "state" }));
    controls.push(el("span", { className: "switch" }, [input, el("span")]));
    return el("label", { className: "row" }, [text, ...controls]);
  }

  function renderSections() {
    const root = $("#sections");
    Settings.SECTIONS.forEach((section, i) => {
      const body = el("div", { className: "section-body" });
      for (const item of section.items) {
        body.append(renderToggle(item));
      }
      const parts = [el("summary", { textContent: section.title })];
      if (section.note) parts.push(el("p", { className: "section-note", textContent: section.note }));
      const details = el("details", { open: i === 0 }, [...parts, body]);
      root.append(details);
    });
  }

  function paint() {
    document.querySelectorAll("[data-key]").forEach((input) => {
      const v = current[input.dataset.key];
      input.checked = isInverted(input.dataset.key) ? !v : !!v;
      const state = input.closest(".row").querySelector(".state");
      if (state) {
        state.textContent = input.checked ? "Shown" : "Hidden";
        state.classList.toggle("is-hidden", !input.checked);
      }
    });
    const on = !!current.enabled;
    $("#enabled").setAttribute("aria-checked", String(on));
    $("#enabled .power-label").textContent = on ? "ON" : "OFF";
    document.body.classList.toggle("disabled", !on);
  }

  // --- Persistence -----------------------------------------------------------
  function save(values) {
    Object.assign(current, values);
    paint();
    Settings.save(values);
    setTimeout(refreshStats, 400);
  }

  function bindInputs() {
    document.addEventListener("change", (e) => {
      const key = e.target.dataset && e.target.dataset.key;
      if (!key) return;
      save({ [key]: isInverted(key) ? !e.target.checked : e.target.checked });
    });
    $("#enabled").addEventListener("click", () => save({ enabled: !current.enabled }));
  }

  // --- Stats from the active tab ----------------------------------------------
  async function refreshStats() {
    let tabs;
    try {
      tabs = await ext.tabs.query({ active: true, currentWindow: true });
    } catch (_) {
      return;
    }
    const tab = tabs && tabs[0];
    if (!tab || !tab.id) return;
    const handle = (res) => {
      if (!res || !res.onFeed) return;
      $("#stat-total").textContent = res.total;
      $("#stat-caption").textContent =
        `of ${res.scanned} loaded posts ${current.gentleMode && !current.readerMode ? "faded" : "hidden"} on this page`;
      const list = $("#stat-breakdown");
      list.textContent = "";
      Object.entries(res.counts)
        .sort((a, b) => b[1] - a[1])
        .forEach(([k, n]) => list.append(el("li", { textContent: `${res.labels[k] || k} · ${n}` })));
    };
    if (!/^https:\/\/www\.linkedin\.com\//.test(tab.url || "https://www.linkedin.com/")) return;
    handle(await Settings.sendToTab(tab.id, { type: "lff-stats" }));
  }

  // --- Firefox host permission (MV3 treats it as optional) ----------------------
  async function checkPermission() {
    if (!ext.permissions || !ext.permissions.contains) return;
    try {
      const has = await ext.permissions.contains({ origins: LINKEDIN });
      $("#permission").hidden = has;
    } catch (_) {}
    $("#grant").addEventListener("click", async () => {
      const ok = await ext.permissions.request({ origins: LINKEDIN });
      if (ok) $("#permission").hidden = true;
    });
  }

  renderSections();
  bindInputs();
  Settings.load().then((s) => {
    current = s;
    paint();
    refreshStats();
  });
  checkPermission();
})();
