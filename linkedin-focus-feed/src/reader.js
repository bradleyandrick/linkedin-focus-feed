// Focus mode (stored as `readerMode`): a full-page layout that redraws the posts that survived filtering.
//
// LinkedIn's page keeps running underneath. The reader copies post content into
// its own shadow root, forwards Like / "more" to LinkedIn's real buttons, and
// scrolls the hidden page along so LinkedIn keeps lazy-loading. Anything that
// can't be redrawn (video, polls, comment threads) opens on the original post.
(function () {
  "use strict";

  const PostView = globalThis.LFFPostView;
  const { analyze, classify, REASONS } = globalThis.LFFRules;

  const SHORT_POST = 160; // characters; short posts are set larger
  const MIN_POSTS = 6; // keep loading until this many are ready to read
  const MAX_DRY_LOADS = 8; // then stop and ask, rather than scrolling forever
  const LOAD_WAIT = 1500;
  const SLOW_START = 10000;

  const h = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === "onclick") node.addEventListener("click", v);
      else if (k === "class") node.className = v;
      else node.setAttribute(k, v === true ? "" : v);
    }
    node.append(...children.flat().filter((c) => c != null && c !== false));
    return node;
  };

  const outLink = (href, props, ...children) =>
    h("a", { href, target: "_blank", rel: "noopener noreferrer", ...props }, ...children);

  // commentarySelector / postSelector: LinkedIn selectors owned by content.js.
  // onExit(): user switched the reader off. onEnter(): switched it back on.
  function create({ commentarySelector, postSelector, onExit, onEnter }) {
    let mode = "off"; // off | reading | original
    let offerReturn = false; // reader was switched off on this page: keep a way back
    let settings = {};
    let entries = []; // feed order: { key, data, el, reasons, view, sig, node, tab }
    let active = null;
    let openedAt = 0;
    let load = { busy: false, dry: 0 };
    let followTimer = null;
    let ui = null;

    // --- Shell -----------------------------------------------------------------
    function mount() {
      if (ui) return;
      const host = h("div", { id: "lff-reader" });
      const shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = globalThis.LFFReaderStyles;

      const tallySummary = h("summary");
      const tallyList = h("ul");
      const index = h("ol", { class: "index", "aria-label": "Posts" });
      const posts = h("div");
      const tail = h("div", { class: "tail" });
      const stream = h("main", { class: "stream", tabindex: "-1" }, h("div", { class: "column" }, posts, tail));
      const app = h("div", { class: "app" },
        h("aside", { class: "rail" },
          h("div", { class: "rail-top" }, h("h1", {}, "LinkedIn Focus Mode"), h("details", { class: "tally" }, tallySummary, tallyList)),
          index,
          h("div", { class: "rail-foot" },
            h("nav", { "aria-label": "LinkedIn" },
              h("a", { href: "/messaging/" }, "Messages"),
              h("a", { href: "/notifications/" }, "Notifications"),
              h("a", { href: "/mynetwork/" }, "Network")),
            h("button", { class: "exit", onclick: exit }, "Back to LinkedIn layout"))),
        stream);
      const back = h("button", { class: "back", onclick: () => (mode === "original" ? setMode("reading") : enter()) }, "Return to Focus Mode");

      shadow.append(style, app, back);
      // Outside <body>, so LinkedIn's app and our own observer never see it.
      document.documentElement.append(host);

      let frame = 0;
      stream.addEventListener("scroll", () => {
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; trackPosition(); });
      }, { passive: true });
      window.addEventListener("keydown", onKey, true);
      // LinkedIn's React app takes over <html> after loading, deleting nodes and
      // classes it doesn't own. Put ours straight back.
      new MutationObserver(heal).observe(document.documentElement, { childList: true, attributes: true, attributeFilter: ["class"] });
      ui = { host, app, back, stream, posts, tail, index, tallySummary, tallyList };
    }

    // Re-applies what LinkedIn may have removed. Safe to call any time.
    function heal() {
      if (!ui || mode === "off" && !offerReturn) return;
      if (!ui.host.isConnected) {
        note("the page removed the reader; putting it back");
        document.documentElement.append(ui.host);
      }
      const root = document.documentElement.classList;
      if ((mode === "reading") !== root.contains("lff-reading")) {
        if (mode === "reading") note("the page reset <html> classes; restoring");
        root.toggle("lff-reading", mode === "reading");
      }
      if (document.body && document.body.inert !== (mode === "reading")) setInert(mode === "reading");
    }

    function setMode(next) {
      const was = mode;
      mode = next;
      if (next !== "off") mount();
      const reading = next === "reading";
      document.documentElement.classList.toggle("lff-reading", reading);
      setInert(reading);
      if (!ui) return;
      ui.app.hidden = !reading;
      ui.back.hidden = !(next === "original" || (next === "off" && offerReturn));
      if (reading && was !== "reading") {
        if (was === "off") {
          openedAt = Date.now();
          load = { busy: false, dry: 0 };
        }
        ui.stream.focus({ preventScroll: true });
      }
    }

    // Keep keyboard and screen-reader focus out of the covered page.
    function setInert(on) {
      if (document.body) document.body.inert = on;
    }

    function exit() {
      const el = active && active.el;
      offerReturn = true;
      setMode("off");
      if (el && el.isConnected) el.scrollIntoView({ block: "start" });
      onExit();
    }

    function enter() {
      offerReturn = false;
      onEnter();
    }

    // --- Posts -------------------------------------------------------------------
    const isLive = (e) => e.el.isConnected && !!e.el.textContent.trim();
    const isKept = (e) => !e.reasons.length || e.el.dataset.lffRevealed === "1";
    const shown = () => entries.filter((e) => e.node);

    // posts: [{ el, data, reasons }] in feed order, from content.js.
    function sync(posts, nextSettings) {
      settings = nextSettings;
      if (mode === "off") return;
      const keyed = posts.map((p) => ({ ...p, key: PostView.keyFor(p.el, p.data) })).filter((p) => p.key);
      const known = new Map(entries.map((e) => [e.key, e]));

      // LinkedIn swapped the whole feed (sort order changed, refreshed): start over.
      if (keyed.length && entries.length && entries.every((e) => !e.el.isConnected) && !keyed.some((p) => known.has(p.key))) {
        clear();
        known.clear();
      }

      let at = -1;
      for (const post of keyed) {
        // Same element, same text: the header just finished loading.
        let entry = known.get(post.key) ||
          entries.find((e) => e.el === post.el && post.data.commentary && e.data.commentary === post.data.commentary);
        if (entry) {
          Object.assign(entry, post);
          known.set(post.key, entry);
          at = entries.indexOf(entry);
        } else {
          entry = { ...post };
          known.set(post.key, entry);
          entries.splice(++at, 0, entry);
        }
        if (isKept(entry)) refreshView(entry);
      }
      render();
    }

    // Never drop a kept post: if its layout can't be read, show its plain text.
    function refreshView(entry) {
      const analysis = analyze(entry.data);
      let view = null;
      try {
        view = PostView.build(entry.el, entry.data, analysis, commentarySelector);
      } catch (err) {
        warnOnce("couldn't read a post's layout, showing its text instead", err);
      }
      entry.view = view || PostView.fallback(entry.data, analysis);
    }

    // Diagnostics: say why the reader opens, closes or gets repaired.
    // Repeats are capped so a fight with the page can't flood the console.
    const noted = {};
    function note(msg) {
      noted[msg] = (noted[msg] || 0) + 1;
      if (noted[msg] <= 3) console.info(`[Focus Feed] reader: ${msg}`, `(${location.pathname})`);
    }

    let warned = false;
    function warnOnce(...args) {
      if (warned) return;
      warned = true;
      console.warn("[Focus Feed] reader:", ...args);
    }

    // Settings changed: re-judge everything, including posts LinkedIn has unloaded.
    function refilter(nextSettings) {
      settings = nextSettings;
      for (const e of entries) e.reasons = classify(e.data, settings);
    }

    function clear() {
      entries = [];
      active = null;
      load = { busy: false, dry: 0 };
      if (!ui) return;
      ui.posts.textContent = "";
      ui.index.textContent = "";
      ui.stream.scrollTop = 0;
    }

    function render() {
      if (!ui) return;
      let post = ui.posts.firstChild;
      let tab = ui.index.firstChild;
      for (const e of entries) {
        if (!isKept(e) || !e.view) {
          if (!e.node) continue;
          if (post === e.node) post = post.nextSibling;
          if (tab === e.tab) tab = tab.nextSibling;
          e.node.remove();
          e.tab.remove();
          e.node = e.tab = e.sig = null;
          if (active === e) active = null;
          continue;
        }
        const live = isLive(e);
        const sig = JSON.stringify([e.view, live]);
        if (!e.node) {
          e.node = drawPost(e, live);
          e.tab = drawTab(e);
          ui.posts.insertBefore(e.node, post);
          ui.index.insertBefore(e.tab, tab);
        } else {
          if (post === e.node) post = post.nextSibling;
          if (tab === e.tab) tab = tab.nextSibling;
          if (e.sig !== sig) redraw(e, live);
        }
        e.sig = sig;
      }
      renderTally();
      renderTail();
      trackPosition();
    }

    // Swap in a fresh node, keeping keyboard focus on the same control.
    function redraw(e, live) {
      const focused = ui.host.shadowRoot.activeElement;
      const act = focused && e.node.contains(focused) ? focused.dataset.act : null;
      const node = drawPost(e, live);
      e.node.replaceWith(node);
      e.node = node;
      const tab = drawTab(e);
      e.tab.replaceWith(tab);
      e.tab = tab;
      if (act) {
        const again = node.querySelector(`[data-act="${act}"]`);
        if (again) again.focus({ preventScroll: true });
      }
    }

    // --- Drawing ------------------------------------------------------------------
    const segments = (parts) => parts.map((p) => (p.href ? outLink(p.href, {}, p.text) : p.text));
    const plain = (parts) => parts.map((p) => p.text).join("");

    function picture(img) {
      return h("img", { src: img.src, alt: img.alt, width: img.w || null, height: img.h || null });
    }

    const EMBED_LABEL = {
      video: "Watch video on the original post",
      document: "Open document on the original post",
      poll: "Vote or see results on the original post",
    };

    function drawPost(e, live) {
      const v = e.view;
      const text = plain(v.body);
      const isShort = text.length <= SHORT_POST && !v.quote && !v.card && !v.images.length && !v.embed;
      const via = v.activity;
      const face = v.avatar
        ? h("img", { class: "face", src: v.avatar, alt: "" })
        : h("div", { class: "face blank", "aria-hidden": "true" }, v.name.slice(0, 1));
      const count = (label, n) => (n ? `${label} (${n})` : label);

      return h("article", { class: "post", "aria-label": `Post by ${v.name}` },
        via && h("p", { class: "via" }, v.actorAvatar && h("img", { class: "via-face", src: v.actorAvatar, alt: "" }), via),
        h("header", { class: "by" },
          face,
          h("div", {},
            v.profile ? outLink(v.profile, { class: "name" }, v.name) : h("span", { class: "name" }, v.name),
            v.headline && h("p", { class: "headline", title: v.headline }, v.headline)),
          v.age && h("span", { class: "age" }, v.age)),
        text && h("div", { class: isShort ? "body short" : "body", dir: "auto" }, segments(v.body)),
        v.canExpand && live && h("button", { class: "more", "data-act": "more", onclick: () => expand(e) }, "Show full post"),
        v.quote && h("blockquote", { class: "quote" }, v.quote.name && h("b", {}, v.quote.name),
          h("div", { class: "body", dir: "auto" }, segments(v.quote.body))),
        !!v.images.length && !v.embed && h("div", { class: v.images.length > 1 ? "media many" : "media" }, v.images.map(picture)),
        v.card && outLink(v.card.href, { class: "card" },
          v.card.image && picture(v.card.image),
          h("div", { class: "card-text" }, h("p", { class: "card-title" }, v.card.title),
            v.card.detail && h("p", { class: "card-detail" }, v.card.detail))),
        v.embed && live && h("button", { class: "embed", "data-act": "embed", onclick: () => openOriginal(e) },
          (v.poster || v.images[0]) && h("img", { src: v.poster || v.images[0].src, alt: "" }), EMBED_LABEL[v.embed]),
        live && h("footer", { class: "actions" },
          v.canLike && h("button", { "data-act": "like", "aria-pressed": String(v.liked), onclick: () => like(e) },
            count(v.liked ? "Liked" : "Like", v.counts.reactions)),
          v.canComment && h("button", { "data-act": "comment", onclick: () => openOriginal(e, "comment") },
            count("Comment", v.counts.comments)),
          h("button", { class: "open", "data-act": "open", onclick: () => openOriginal(e) }, "Open original")));
    }

    function drawTab(e) {
      const v = e.view;
      const gist = plain(v.body).replace(/\s+/g, " ").slice(0, 90) || (v.card && v.card.title) || { video: "Video", document: "Document", poll: "Poll" }[v.embed] || "Photo";
      return h("li", {}, h("button", { onclick: () => goTo(e) },
        h("b", {}, v.name), h("span", { class: "when" }, v.age || ""), h("span", { class: "gist" }, gist)));
    }

    function renderTally() {
      const filtered = entries.filter((e) => !isKept(e));
      const counts = {};
      for (const e of filtered) counts[e.reasons[0]] = (counts[e.reasons[0]] || 0) + 1;
      ui.tallySummary.textContent = `${shown().length} to read, ${filtered.length} filtered`;
      ui.tallyList.replaceChildren(...Object.entries(counts).sort((a, b) => b[1] - a[1])
        .map(([k, n]) => h("li", {}, h("span", {}, REASONS[k] || k), h("span", {}, String(n)))));
    }

    let tailSig = "";
    function renderTail() {
      const n = shown().length;
      let title = null, text, button = null;
      if (settings.hideFeed) {
        title = "Your feed is hidden";
        text = "Turn on “The feed itself” in the Focus Feed popup to read posts here.";
      } else if (!entries.length && Date.now() - openedAt > SLOW_START) {
        title = "No posts found yet";
        text = "LinkedIn may still be loading, or it may have changed its page. You can switch back to the LinkedIn layout to check.";
      } else if (!entries.length) {
        text = "Loading your feed…";
      } else if (load.dry >= MAX_DRY_LOADS) {
        title = n ? "You’re caught up" : "Nothing passed your filters";
        text = n ? "No more posts passed your filters in the last few loads." : "Every post loaded so far was filtered. The counts are in the top corner.";
        button = "Look for more posts";
      } else {
        text = "Looking for more posts…";
      }
      const sig = [title, text, button].join("|");
      if (sig === tailSig) return;
      tailSig = sig;
      ui.tail.replaceChildren(...[
        title && h("h2", {}, title),
        h("p", { role: "status" }, text),
        button && h("button", { onclick: () => { load.dry = 0; renderTail(); loadMore(); } }, button),
      ].filter(Boolean));
    }

    // --- Position, navigation, loading -----------------------------------------------
    function trackPosition() {
      if (mode !== "reading") return;
      const list = shown();
      if (list.length) {
        const { stream } = ui;
        const line = stream.getBoundingClientRect().top + stream.clientHeight * 0.3;
        let current = list[0];
        for (const e of list) if (e.node.getBoundingClientRect().top <= line) current = e;
        const i = list.indexOf(current);
        list.forEach((e, j) => {
          const button = e.tab.firstChild;
          button.classList.toggle("seen", j < i);
          if (j === i) button.setAttribute("aria-current", "true");
          else button.removeAttribute("aria-current");
        });
        if (current !== active) {
          active = current;
          current.tab.scrollIntoView({ block: "nearest" });
          followNative();
        }
        if (list.length < MIN_POSTS || i >= list.length - 3) loadMore();
      } else if (entries.length) {
        loadMore();
      }
    }

    // Bring the covered page to the same post, so its images load and
    // "Open original" is already in place.
    function followNative() {
      clearTimeout(followTimer);
      followTimer = setTimeout(() => {
        if (mode === "reading" && !load.busy && active && active.el.isConnected) active.el.scrollIntoView({ block: "center" });
      }, 250);
    }

    function goTo(e) {
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      e.node.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
    }

    function step(by) {
      const list = shown();
      const next = list[list.indexOf(active) + by];
      if (next) goTo(next);
    }

    function loadMore() {
      if (load.busy || load.dry >= MAX_DRY_LOADS || settings.hideFeed || document.hidden) return;
      const last = entries.filter((e) => e.el.isConnected).pop();
      if (!last) return;
      const run = load;
      run.busy = true;
      const before = shown().length;
      // Filtered posts can be display:none, so scroll their nearest visible ancestor.
      let target = last.el;
      while (target && !target.getClientRects().length) target = target.parentElement;
      if (target) target.scrollIntoView({ block: "end" });
      window.scrollTo(0, document.documentElement.scrollHeight);
      const more = Array.from(document.querySelectorAll("main button")).find(
        (b) => /^(show|load|see) more( feed)?( results| updates| posts)?$/i.test(b.textContent.trim()) && !b.closest(postSelector));
      if (more) more.click();
      setTimeout(() => {
        run.busy = false;
        if (run !== load || mode !== "reading") return;
        run.dry = shown().length > before ? 0 : run.dry + 1;
        renderTail();
        followNative();
        trackPosition();
      }, LOAD_WAIT);
    }

    // --- Actions, forwarded to LinkedIn's own controls -----------------------------------
    function resync(e) {
      if (!isLive(e)) return;
      refreshView(e);
      render();
    }

    function like(e) {
      const button = PostView.findAction(e.el, "like");
      if (!button) return openOriginal(e);
      button.click();
      setTimeout(() => resync(e), 400); // show what LinkedIn actually recorded
    }

    function expand(e) {
      const button = PostView.findExpand(e.el, commentarySelector);
      if (button) button.click();
      setTimeout(() => resync(e), 200);
    }

    function openOriginal(e, action) {
      if (!e.el.isConnected) return;
      setMode("original");
      e.el.scrollIntoView({ block: action ? "end" : "center" });
      const button = action && PostView.findAction(e.el, action);
      if (button) button.click();
      ui.back.focus({ preventScroll: true });
    }

    function onKey(ev) {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (mode === "original" && ev.key === "Escape" && ev.composedPath()[0] === ui.back) return setMode("reading");
      if (mode !== "reading") return;
      const run = {
        j: () => step(1),
        k: () => step(-1),
        l: () => active && isLive(active) && like(active),
        o: () => active && openOriginal(active),
      }[ev.key];
      if (!run) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (!ev.repeat || ev.key === "j" || ev.key === "k") run();
    }

    return {
      sync, refilter, setInert,
      // Called on every pass; keeps "original" mode until the user returns.
      // why: shown in the console when the reader closes, to diagnose it.
      setActive(on, onFeed, why) {
        if (mode !== "off" && !on) note(`closing: ${why}`);
        if (mode === "off" && on) note("opening");
        if (!onFeed) offerReturn = false;
        if (on) offerReturn = false;
        if (on && mode === "off") setMode("reading");
        else if (!on && (mode !== "off" || (ui && !offerReturn))) setMode("off");
        if (!onFeed && entries.length) clear();
        heal();
      },
      isReading: () => mode === "reading",
    };
  }

  globalThis.LFFReader = { create };
})();
