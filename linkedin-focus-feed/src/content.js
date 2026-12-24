// LinkedIn Focus Feed — content script.
// Finds feed posts, extracts plain-text signals, asks LFFRules.classify()
// whether to hide them, and applies "gentle" (fade + collapse) or strict hiding.
(function () {
  "use strict";

  const { analyze, classify, REASONS, PREMIUM_UPSELL } = globalThis.LFFRules;
  const Settings = globalThis.LFFSettings;
  const ext = Settings.ext();

  let settings = { ...Settings.DEFAULTS };

  // ---------------------------------------------------------------------------
  // Selectors. LinkedIn ships two DOMs (legacy class-based + the 2025+ obfuscated
  // one), so every lookup lists both.
  // ---------------------------------------------------------------------------
  const POST_SELECTORS = [
    "[componentkey='container-update-list_mainFeed-lazy-container'] > div[data-lazy-mount-id] > div[data-display-contents='true'] > div",
    "div.feed-shared-update-v2",
    "div[data-urn^='urn:li:activity']",
    "div[data-id^='urn:li:activity']",
    "div[data-id^='urn:li:aggregate']",
  ].join(",");
  const FALLBACK_POST_SELECTOR = "main [role='listitem']";

  const COMMENTARY_SELECTOR = [
    "span[data-testid='expandable-text-box']",
    ".update-components-text",
    ".feed-shared-inline-show-more-text",
    ".feed-shared-update-v2__description",
  ].join(",");

  const FLAG_SELECTORS = {
    hasVideo: "video, [data-view-name*='video'], .update-components-linkedin-video",
    hasDocument: "[data-view-name='feed-document-container'], .update-components-document__container, .document-s-container",
    hasPoll: ".update-components-poll, [data-view-name*='poll']",
  };
  const FOLLOW_SELECTOR = "button[aria-label^='Follow '], [data-view-name='edge-creation-follow-action']";
  const AUTHOR_SELECTOR = "a[href*='/in/'], a[href*='/company/'], a[href*='/showcase/'], a[href*='/school/']";

  // Sidebar / chrome modules: CSS selectors plus heading text fallbacks.
  const CHROME = {
    hideNews: {
      css: ["[data-view-name='news-module']", "#feed-news-module", ".feed-news-module"],
      headings: ["linkedin news", "top stories"],
    },
    hideAddToFeed: {
      css: [".feed-follows-module", "[data-view-name='feed-follow-recommendations']"],
      headings: ["add to your feed"],
    },
    hidePremium: {
      css: [
        "[data-view-name='premium-upsell-card']", "[data-view-name*='premium-upsell']",
        ".premium-upsell-link", ".gp-promo-embedded-card-three", "a[href*='/premium/products']",
      ],
      headings: ["try premium", "unlock premium", "retry premium for", "restart your free trial", "start your free trial"],
      // Matched anywhere on the page (cards move between sidebar, top bar, feed).
      pattern: PREMIUM_UPSELL,
    },
    hideRailAds: {
      css: [
        "iframe[componentkey='MainFeedDesktopNav_feed_ad']", ".ad-banner-container",
        "[data-view-name='ad-banner']", "aside .ads-container",
      ],
      headings: [],
    },
    hideGames: {
      css: ["[data-view-name*='games']", "[data-view-name*='puzzle']"],
      headings: ["today's puzzles", "today’s puzzles", "today's games", "today’s games"],
    },
    hideLearning: {
      css: ["[data-view-name*='learning']", ".learning-top-courses"],
      headings: ["linkedin learning", "today's top courses", "today’s top courses"],
    },
    hideMessagingOverlay: {
      css: ["#msg-overlay", ".msg-overlay-container", "aside.msg-overlay-container", "[data-view-name='message-overlay']"],
      headings: [],
    },
  };

  // ---------------------------------------------------------------------------
  // Styles
  // ---------------------------------------------------------------------------
  function injectStyles() {
    if (document.getElementById("lff-styles")) return;
    const chromeCss = Object.entries(CHROME)
      .map(([key, { css }]) => {
        const sel = [...css, `[data-lff-chrome="${key}"]`].map((s) => `html.lff-on.lff-${key} ${s}`).join(",\n");
        return `${sel} { display: none !important; }`;
      })
      .join("\n");

    const style = document.createElement("style");
    style.id = "lff-styles";
    style.textContent = `
html.lff-reading { overflow: hidden !important; }
html.lff-on .lff-hide { display: none !important; }

html.lff-on .lff-gentle {
  position: relative !important;
  max-height: 56px !important;
  overflow: hidden !important;
  cursor: pointer !important;
}
html.lff-on .lff-gentle > * { opacity: 0.06 !important; pointer-events: none !important; transition: opacity .15s; }
html.lff-on .lff-gentle:hover > * { opacity: 0.35 !important; }
html.lff-on .lff-gentle::before {
  content: "Faded · " attr(data-lff-label) "  —  click to show";
  position: absolute; inset: 0; z-index: 2;
  display: flex; align-items: center; justify-content: center;
  font: 600 12px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  color: #5e6b73; letter-spacing: .2px;
  background: repeating-linear-gradient(135deg, rgba(0,0,0,.02) 0 8px, rgba(0,0,0,.045) 8px 16px), rgba(243,242,239,.92);
  border-radius: 8px;
}

${chromeCss}
`;
    (document.head || document.documentElement).appendChild(style);
  }

  function syncRootClasses() {
    const root = document.documentElement;
    root.classList.toggle("lff-on", !!settings.enabled);
    for (const key of Object.keys(CHROME)) root.classList.toggle(`lff-${key}`, !!settings[key]);
  }

  // ---------------------------------------------------------------------------
  // Post discovery + signal extraction
  // ---------------------------------------------------------------------------
  // The feed and its tabs (/, /feed/, /feed/foryou/, /feed/following/…), not
  // deeper pages like /feed/update/<post> or /feed/hashtag/<tag>/.
  const isMainFeed = () => /^\/(feed(\/[\w-]+)?\/?)?$/.test(location.pathname);
  const isFeedPage = () => location.pathname === "/" || location.pathname.startsWith("/feed");

  function findPosts() {
    let candidates = Array.from(document.querySelectorAll(POST_SELECTORS));
    if (!candidates.length) candidates = Array.from(document.querySelectorAll(FALLBACK_POST_SELECTOR));
    const all = new Set(candidates);
    // Keep only the outermost match (nested matches are comments, reshares, carousels).
    return candidates.filter((el) => {
      if (el.closest("aside, header, nav")) return false;
      for (let p = el.parentElement; p; p = p.parentElement) if (all.has(p)) return false;
      return true;
    });
  }

  const ACTION_WORDS = new Set(["like", "comment", "repost", "send", "share"]);

  // Rendered lines up to (not including) the Like/Comment/Repost bar, so
  // comment threads never influence classification.
  function readLines(el) {
    const raw = (el.innerText || "").split("\n").map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < raw.length; i++) {
      if (ACTION_WORDS.has(raw[i].toLowerCase())) {
        const window = raw.slice(i, i + 5).map((l) => l.toLowerCase());
        if (window.filter((w) => ACTION_WORDS.has(w)).length >= 3) return raw.slice(0, i);
      }
    }
    return raw;
  }

  function extract(el) {
    const flags = {};
    for (const [flag, sel] of Object.entries(FLAG_SELECTORS)) flags[flag] = !!el.querySelector(sel);
    const commentaryEl = el.querySelector(COMMENTARY_SELECTOR);
    // Only the post's own header: reshared posts and comments have authors and
    // Follow buttons of their own.
    const inHeader = (node) =>
      !commentaryEl || !!(node.compareDocumentPosition(commentaryEl) & Node.DOCUMENT_POSITION_FOLLOWING);
    const author = Array.from(el.querySelectorAll(AUTHOR_SELECTOR)).find(inHeader);
    flags.hasAuthor = !!author;
    flags.authorIsCompany = !!author && !/\/in\//.test(author.getAttribute("href") || "");
    flags.hasFollowButton = Array.from(el.querySelectorAll(FOLLOW_SELECTOR))
      .some((b) => inHeader(b) && !/^following/i.test(b.textContent.trim()));
    return {
      lines: readLines(el),
      commentary: commentaryEl ? commentaryEl.innerText || commentaryEl.textContent : null,
      flags,
    };
  }

  // Per-post cache, refreshed when the post's text changes.
  const cache = new WeakMap(); // el -> { sig, data, reasons }

  function applyResult(el, reasons) {
    const hide = reasons.length > 0 && el.dataset.lffRevealed !== "1";
    const gentle = hide && settings.gentleMode && !reasons.includes("feedPaused");
    el.classList.toggle("lff-hide", hide && !gentle);
    el.classList.toggle("lff-gentle", gentle);
    if (reasons.length) {
      el.dataset.lffReasons = reasons.join(" ");
      el.dataset.lffLabel = reasons.map((r) => REASONS[r] || r).join(", ");
    } else {
      delete el.dataset.lffReasons;
      delete el.dataset.lffLabel;
    }
  }

  // Posts load in stages and get redrawn. If the "Jane likes this" line drops
  // out of the same post later on, remember it instead of changing our mind.
  function keepActivity(data, previous) {
    const opening = (d) => (d.commentary || "").trim().slice(0, 80);
    if (!opening(data) || opening(data) !== opening(previous)) return;
    data.activityLine = analyze(previous).activityLine;
  }

  function processPost(el, force) {
    const sig = el.textContent.length;
    let entry = cache.get(el);
    if (!entry || entry.sig !== sig) {
      // innerText needs layout, so un-hide while reading. applyResult() below
      // puts the class back before the browser paints.
      el.classList.remove("lff-hide");
      const data = extract(el);
      if (entry) keepActivity(data, entry.data);
      entry = { sig, data };
      cache.set(el, entry);
      force = true;
    }
    if (force || !entry.reasons) {
      entry.reasons = classify(entry.data, settings);
      applyResult(el, entry.reasons);
    }
  }

  // ---------------------------------------------------------------------------
  // Sidebar modules found by heading text
  // ---------------------------------------------------------------------------
  function markChromeByHeadings() {
    const scopes = document.querySelectorAll("aside, [role='complementary']");
    for (const [key, { headings }] of Object.entries(CHROME)) {
      if (!headings.length || !settings[key]) continue;
      for (const scope of scopes) {
        for (const h of scope.querySelectorAll("h2, h3, h4, p, span")) {
          if (h.childElementCount > 1) continue;
          const t = h.textContent.trim().toLowerCase();
          if (!headings.some((x) => t === x || t.startsWith(x))) continue;
          const target = findCard(h);
          if (target) target.dataset.lffChrome = key;
        }
      }
    }
    markChromeByPattern();
  }

  // Climb from a text element to the card that contains it. A "card" is the
  // first ancestor that is drawn like one (rounded box with a background,
  // border or shadow, and card-sized), or failing that a semantic card marker.
  // Never climbs past landmarks, into the feed, or into large text blocks, and
  // returns null rather than guessing (hiding too much is worse than too little).
  const LANDMARKS = new Set(["BODY", "HTML", "MAIN", "ASIDE", "NAV", "HEADER", "FOOTER"]);
  const CARD_MARKER = "section, li, .artdeco-card, [role='region'], [role='listitem']";

  function looksLikeCard(node) {
    if (node.offsetWidth < 150 || node.offsetHeight < 60) return false;
    const cs = getComputedStyle(node);
    if (!(parseFloat(cs.borderTopLeftRadius) > 0)) return false;
    const bg = cs.backgroundColor;
    const hasBg = bg && bg !== "transparent" && !/rgba\(.*,\s*0\)$/.test(bg);
    return hasBg || cs.boxShadow !== "none" || parseFloat(cs.borderTopWidth) > 0;
  }

  function findCard(el, maxText = 400) {
    let marker = null;
    for (let node = el; node && !LANDMARKS.has(node.tagName); node = node.parentElement) {
      if (node.textContent.trim().length > maxText) break;
      if (node.querySelector(POST_SELECTORS)) break;
      if (looksLikeCard(node)) return node;
      if (!marker && node.matches(CARD_MARKER)) marker = node;
    }
    return marker;
  }

  // Page-wide text search for distinctive upsell copy (e.g. "Restart your
  // free trial"). Feed posts are skipped: the classifier handles those.
  function markChromeByPattern() {
    const active = Object.entries(CHROME).filter(([key, c]) => c.pattern && settings[key]);
    if (!active.length || !document.body) return;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p || p.closest("[data-lff-chrome], [data-lff-reasons], script, style")) return NodeFilter.FILTER_REJECT;
        const len = n.nodeValue.trim().length;
        return len > 6 && len < 200 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      for (const [key, { pattern }] of active) {
        if (!pattern.test(n.nodeValue)) continue;
        if (n.parentElement.closest(POST_SELECTORS)) continue; // classifier's job
        const card = findCard(n.parentElement);
        if (card) card.dataset.lffChrome = key;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // "Sort by recent"
  // ---------------------------------------------------------------------------
  // LinkedIn resets the feed to "Top" on every load. We open the sort menu and
  // pick Recent/Latest once per page view. Retries until the control has
  // rendered, waits for the menu to open, and never fights a manual choice
  // made after that.
  const SORT_TOGGLE_SELECTORS = [
    "[data-view-name='feed-nav-feed-sort-toggle']",
    ".feed-sort-toggle-dsa__trigger",
    "button[aria-label*='sort' i]",
    "[role='button'][aria-label*='sort' i]",
  ];
  const SORT_RECENT_SELECTORS = [
    "[data-view-name='feed-sort-view-set-recent']",
    "[data-view-name*='sort'][data-view-name*='recent' i]",
  ];
  const RECENT_WORD = /^(most\s+)?(recent|latest)$/i;
  const log = (...args) => console.debug("[Focus Feed] sort:", ...args);

  const sortState = { href: null, attempts: 0, done: false, busy: false };

  const isVisible = (el) => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  const shortText = (el) => (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();

  // Posts have their own "Most relevant / Most recent" comment sorter; ignore it.
  const outsidePosts = (el) => !el.closest(POST_SELECTORS);

  function findSortToggle() {
    for (const sel of SORT_TOGGLE_SELECTORS) {
      for (const el of document.querySelectorAll(sel)) if (isVisible(el) && outsidePosts(el)) return el;
    }
    // Text fallback: the legacy control reads "Sort by: Top".
    for (const el of document.querySelectorAll("main button, main [role='button']")) {
      const t = shortText(el);
      if (t.length < 40 && /^sort by\b/i.test(t) && isVisible(el) && outsidePosts(el)) return el;
    }
    return null;
  }

  // Only trust the control's *visible label* ("Sort by: Recent"), not hidden
  // menu text nested inside it.
  function toggleShowsRecent(toggle) {
    const label = shortText(toggle);
    return label.length < 40 && /\b(recent|latest)\b/i.test(label) && !/\btop\b/i.test(label);
  }

  function findRecentOption() {
    for (const sel of SORT_RECENT_SELECTORS) {
      const el = document.querySelector(sel);
      if (isVisible(el)) return el;
    }
    const candidates = document.querySelectorAll(
      "[role='menuitem'], [role='menuitemradio'], [role='option'], .artdeco-dropdown__item, li button, li [role='button'], button"
    );
    for (const el of candidates) {
      if (RECENT_WORD.test(shortText(el)) && isVisible(el) && outsidePosts(el)) return el;
    }
    return null;
  }

  function waitFor(fn, timeout = 3000, interval = 100) {
    return new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        const found = fn();
        if (found || Date.now() - started > timeout) return resolve(found || null);
        setTimeout(tick, interval);
      };
      tick();
    });
  }

  async function maybeSortRecent() {
    if (!settings.enabled || !settings.sortRecent || !location.pathname.startsWith("/feed")) return;
    if (sortState.href !== location.href) Object.assign(sortState, { href: location.href, attempts: 0, done: false });
    if (sortState.done || sortState.busy || sortState.attempts >= 3) return;

    const toggle = findSortToggle();
    if (!toggle) return; // not rendered yet; the next pass will retry
    if (toggleShowsRecent(toggle)) {
      sortState.done = true;
      return log("already Recent");
    }

    sortState.busy = true;
    reader.setInert(false); // LinkedIn's menu needs focus to open
    sortState.attempts++;
    try {
      log(`opening sort menu (attempt ${sortState.attempts})`, toggle);
      toggle.click();
      const option = await waitFor(findRecentOption);
      if (option) {
        option.click();
        sortState.done = true;
        log("switched to", shortText(option));
      } else {
        log("menu opened but no Recent/Latest option found");
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        if (sortState.attempts >= 3) {
          console.warn("[Focus Feed] Couldn't find LinkedIn's sort control. Inspect the “Sort by” menu and share its HTML.");
        }
      }
    } finally {
      sortState.busy = false;
      reader.setInert(reader.isReading());
    }
  }

  // ---------------------------------------------------------------------------
  // Focus mode (the reader): redraws the posts we keep in a separate layout (src/reader.js)
  // ---------------------------------------------------------------------------
  const reader = globalThis.LFFReader.create({
    commentarySelector: COMMENTARY_SELECTOR,
    postSelector: POST_SELECTORS,
    onExit: () => Settings.save({ readerMode: false }),
    onEnter: () => Settings.save({ readerMode: true }),
  });

  // ---------------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------------
  function run(force) {
    injectStyles(); // LinkedIn can remove it; no-op while it's there
    syncRootClasses();
    const reading = settings.enabled && settings.readerMode && isMainFeed();
    guard(() => reader.setActive(reading, settings.enabled && isMainFeed(),
      !settings.enabled ? "extension switched off" : !settings.readerMode ? "Focus mode setting is off" : `not the feed page (${location.pathname})`));
    // The reader (if any) is drawn now, so the load-time placeholder can go.
    const boot = document.getElementById("lff-boot");
    if (boot) boot.remove();
    if (!settings.enabled) return;
    markChromeByHeadings();
    maybeSortRecent();
    if (!isFeedPage()) return;
    const posts = findPosts();
    for (const el of posts) processPost(el, force);
    if (!reading) return;
    guard(() => {
      if (force) reader.refilter(settings);
      reader.sync(posts.map((el) => ({ el, data: cache.get(el).data, reasons: cache.get(el).reasons })), settings);
    });
  }

  // A reader problem must never stop filtering.
  let lastError = "";
  function guard(fn) {
    try {
      fn();
    } catch (err) {
      if (String(err) !== lastError) console.error("[Focus Feed] reader view failed:", err);
      lastError = String(err);
    }
  }

  function resetAll() {
    document.querySelectorAll(".lff-hide, .lff-gentle, [data-lff-reasons]").forEach((el) => {
      el.classList.remove("lff-hide", "lff-gentle");
      delete el.dataset.lffReasons;
      delete el.dataset.lffLabel;
    });
    document.querySelectorAll("[data-lff-chrome]").forEach((el) => delete el.dataset.lffChrome);
  }

  let timer = null;
  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      run(false);
    }, 200);
  }

  // Gentle mode: clicking a faded post reveals it for the rest of the page view.
  document.addEventListener(
    "click",
    (e) => {
      const el = e.target.closest && e.target.closest(".lff-gentle");
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      el.dataset.lffRevealed = "1";
      el.classList.remove("lff-gentle");
    },
    true
  );

  // Popup asks for stats about the current tab.
  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== "lff-stats") return;
    const counts = {};
    let total = 0;
    document.querySelectorAll("[data-lff-reasons]").forEach((el) => {
      total++;
      const first = el.dataset.lffReasons.split(" ")[0];
      counts[first] = (counts[first] || 0) + 1;
    });
    const scanned = isFeedPage() ? findPosts().length : 0;
    sendResponse({ total, scanned, counts, labels: REASONS, onFeed: isFeedPage() });
  });

  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    for (const [key, { oldValue, newValue }] of Object.entries(changes)) {
      if (key === "readerMode" || key === "enabled") console.info(`[Focus Feed] setting ${key} changed: ${oldValue} → ${newValue}`);
      settings[key] = newValue === undefined ? Settings.DEFAULTS[key] : newValue;
    }
    resetAll();
    run(true);
  });

  injectStyles();
  Settings.load().then((s) => {
    settings = s;
    run(true);
    new MutationObserver(schedule).observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
    });
    // Safety net for lazy-loaded text that doesn't add nodes.
    setInterval(() => run(false), 2000);
  });
})();
