// Shared settings schema used by both the popup and the content script.
// Loaded as a plain script (no modules) so it works in Firefox and Chrome MV3
// content scripts, and via require() in Node tests.
(function (root) {
  const DEFAULTS = {
    // Master + display
    enabled: true,
    gentleMode: true, // fade + collapse instead of removing
    readerMode: false, // "Focus mode": redraw kept posts in our own full-page layout
    hideFeed: false, // hide every post
    sortRecent: false, // switch feed to "Recent" automatically

    // The feed is your connections, people you follow, and whatever they
    // interacted with (see rules.js). Company pages are the one choice.
    showPages: false,

    // Page clean-up
    hideNews: true,
    hideAddToFeed: true,
    hidePremium: true,
    hideRailAds: true,
    hideGames: true,
    hideLearning: true,
    hideMessagingOverlay: false,
  };

  // Popup layout: one switch per item, on = you see it. `invert: true` marks
  // items stored as hide* flags, so the switch shows the opposite.
  const SECTIONS = [
    {
      id: "sources",
      title: "In your feed",
      note: "Always shown: your connections, people you follow, and posts they reacted to, commented on or reposted. To stop seeing someone, unfollow them on LinkedIn.",
      items: [
        { key: "showPages", label: "Company pages you follow", hint: "Off: only shown when someone in your network interacts" },
      ],
    },
    {
      id: "page",
      title: "Show on the page",
      note: "On = shown.",
      items: [
        { key: "hideFeed", invert: true, label: "The feed itself", hint: "Turn off to hide every post" },
        { key: "hideNews", invert: true, label: "LinkedIn News" },
        { key: "hideAddToFeed", invert: true, label: "“Add to your feed” suggestions" },
        { key: "hidePremium", invert: true, label: "Premium upsells" },
        { key: "hideRailAds", invert: true, label: "Sidebar ads" },
        { key: "hideGames", invert: true, label: "Games & puzzles" },
        { key: "hideLearning", invert: true, label: "LinkedIn Learning promos" },
        { key: "hideMessagingOverlay", invert: true, label: "Messaging pop-up" },
      ],
    },
  ];

  const api = {
    DEFAULTS, SECTIONS,
    // Browser storage helper (Firefox exposes `browser`, Chrome exposes `chrome`).
    ext: () => (typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : null),
    async load() {
      const ext = api.ext();
      const stored =
        typeof browser !== "undefined"
          ? await ext.storage.sync.get(DEFAULTS)
          : await new Promise((resolve) => ext.storage.sync.get(DEFAULTS, resolve));
      return { ...DEFAULTS, ...stored };
    },
    save(values) {
      const ext = api.ext();
      return typeof browser !== "undefined"
        ? ext.storage.sync.set(values)
        : new Promise((resolve) => ext.storage.sync.set(values, resolve));
    },
    // Promise wrapper for tabs.sendMessage across Firefox/Chrome.
    sendToTab(tabId, msg) {
      const ext = api.ext();
      if (typeof browser !== "undefined") return ext.tabs.sendMessage(tabId, msg).catch(() => null);
      return new Promise((resolve) =>
        ext.tabs.sendMessage(tabId, msg, (res) => {
          void ext.runtime.lastError;
          resolve(res || null);
        })
      );
    },
  };

  root.LFFSettings = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
