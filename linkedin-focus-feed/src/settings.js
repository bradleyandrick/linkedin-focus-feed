// Shared settings schema used by both the popup and the content script.
// Loaded as a plain script (no modules) so it works in Firefox and Chrome MV3
// content scripts, and via require() in Node tests.
(function (root) {
  const DEFAULTS = {
    // Master + display
    enabled: true,
    gentleMode: true, // fade + collapse instead of removing
    wideMode: false,
    hideFeed: false, // "focus mode": hide every post
    sortRecent: false, // switch feed to "Recent" automatically

    // Whose posts you see
    hidePromoted: true,
    hideSuggested: true,
    hideRecommended: true,
    hideNetworkActivity: false, // "X likes / commented on / reposted this"
    hideStrangers: true, // authors you neither follow nor are connected to
    hideFollowedPeople: true, // people you follow but aren't connected with
    hidePages: false, // company / showcase / newsletter pages
    hideInfluencers: true, // "Top Voice", "creator", "helping X do Y" headlines (non-connections)

    // Content quality
    filterAiHype: true,
    filterEngagementBait: true,
    filterSelfPromo: true,
    filterHashtagSpam: true,
    sensitivity: "balanced", // strict | balanced | relaxed
    contentFiltersSkipConnections: false,
    keepLifeUpdates: true, // never content-filter new jobs, anniversaries, etc.

    // Post formats
    hideJobs: true,
    hidePolls: true,
    hideVideos: false,
    hideDocuments: false,
    hideArticles: false,
    hideEvents: false,
    maxAge: "off", // off | day | week | month

    // Your lists (newline or comma separated)
    blockKeywords: "",
    allowKeywords: "",
    allowAuthors: "",

    // Page clean-up
    hideNews: true,
    hideAddToFeed: true,
    hidePremium: true,
    hideRailAds: true,
    hideGames: true,
    hideLearning: true,
    hideMessagingOverlay: false,
  };

  // One-click presets. Only the keys listed are changed.
  const PRESETS = {
    network: {
      label: "My network only",
      values: {
        hideNetworkActivity: false, hideStrangers: true, hideFollowedPeople: true,
        hidePages: false, hideInfluencers: true, filterAiHype: true,
        filterEngagementBait: true, filterSelfPromo: true, filterHashtagSpam: true,
        sensitivity: "balanced", hidePromoted: true, hideSuggested: true, hideRecommended: true,
      },
    },
    balanced: {
      label: "Balanced",
      values: {
        hideNetworkActivity: false, hideStrangers: true, hideFollowedPeople: false,
        hidePages: false, hideInfluencers: true, filterAiHype: true,
        filterEngagementBait: true, filterSelfPromo: true, filterHashtagSpam: true,
        sensitivity: "relaxed", hidePromoted: true, hideSuggested: true, hideRecommended: true,
      },
    },
    light: {
      label: "Ads only",
      values: {
        hideNetworkActivity: false, hideStrangers: false, hideFollowedPeople: false,
        hidePages: false, hideInfluencers: false, filterAiHype: false,
        filterEngagementBait: false, filterSelfPromo: false, filterHashtagSpam: false,
        hidePromoted: true, hideSuggested: true, hideRecommended: true,
      },
    },
  };

  // Popup layout. Every content switch means "on = you see it".
  // `invert: true` marks items whose stored key is a hide*/filter* flag, so the
  // popup shows the opposite of the stored value (stored true = hidden = switch off).
  // type: toggle (default) | select | list
  const SECTIONS = [
    {
      id: "sources",
      title: "Show posts from",
      note: "On = shown in your feed. Your 1st-degree connections are always shown.",
      items: [
        { key: "hideNetworkActivity", invert: true, label: "Connection activity", hint: "Posts your connections liked, commented on or reposted" },
        { key: "hidePages", invert: true, label: "Companies & pages you follow", hint: "Org and community news" },
        { key: "hideFollowedPeople", invert: true, label: "People you follow (not connected)", hint: "Creators you follow but don't actually know" },
        { key: "hideStrangers", invert: true, label: "People outside your network", hint: "Not connected, not followed" },
        { key: "hideInfluencers", invert: true, label: "Influencer-style authors", hint: "Top Voice, “helping founders…”, coaches. Connections are never hidden" },
        { key: "hideSuggested", invert: true, label: "Suggested posts" },
        { key: "hideRecommended", invert: true, label: "Recommended posts", hint: "Includes “From your activity”" },
        { key: "hidePromoted", invert: true, label: "Ads (Promoted)" },
      ],
    },
    {
      id: "content",
      title: "Show content like",
      note: "On = shown. Off = filtered, even from connections unless you trust them below.",
      items: [
        { key: "filterAiHype", invert: true, label: "AI hype & hot takes", hint: "“How AI changed my workflow”, ChatGPT tips" },
        { key: "filterEngagementBait", invert: true, label: "Engagement bait", hint: "“Agree?”, ♻️ repost, “comment YES”" },
        { key: "filterSelfPromo", invert: true, label: "Self-promotion", hint: "“Link in comments”, webinars, DM me" },
        { key: "filterHashtagSpam", invert: true, label: "Hashtag-stuffed posts" },
        {
          key: "sensitivity", label: "How strictly to filter", type: "select",
          options: [["relaxed", "Relaxed"], ["balanced", "Balanced"], ["strict", "Strict"]],
        },
        { key: "keepLifeUpdates", label: "Always show life updates", hint: "New jobs, promotions, anniversaries, even if they trip a filter" },
        { key: "contentFiltersSkipConnections", label: "Trust my connections", hint: "Never content-filter posts written by 1st-degree connections" },
      ],
    },
    {
      id: "formats",
      title: "Show post types",
      note: "On = shown.",
      items: [
        { key: "hideJobs", invert: true, label: "Hiring & job posts" },
        { key: "hidePolls", invert: true, label: "Polls" },
        { key: "hideVideos", invert: true, label: "Videos" },
        { key: "hideDocuments", invert: true, label: "Carousels / documents" },
        { key: "hideArticles", invert: true, label: "Articles & newsletters" },
        { key: "hideEvents", invert: true, label: "Events" },
        {
          key: "maxAge", label: "Show posts up to", type: "select",
          options: [["off", "Any age"], ["day", "1 day old"], ["week", "1 week old"], ["month", "1 month old"]],
        },
      ],
    },
    {
      id: "lists",
      title: "Your lists",
      items: [
        { key: "allowAuthors", label: "Always show these people / pages", type: "list", placeholder: "Jane Doe\nEarth Genome" },
        { key: "allowKeywords", label: "Always show posts mentioning", type: "list", placeholder: "climate\nconservation" },
        { key: "blockKeywords", label: "Hide posts mentioning", type: "list", placeholder: "crypto\nmindset" },
      ],
    },
    {
      id: "page",
      title: "Show on the page",
      note: "On = shown.",
      items: [
        { key: "hideFeed", invert: true, label: "The feed itself", hint: "Turn off for focus mode: notifications & messages only" },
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
    DEFAULTS, PRESETS, SECTIONS,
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
