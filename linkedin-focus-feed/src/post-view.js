// Turns a native LinkedIn post into a plain "view" object that the reader can
// draw in its own layout. Text helpers are pure (tested in Node); build() reads
// the DOM but never changes it.
(function (root) {
  "use strict";

  const PROFILE_LINK = "a[href*='/in/'], a[href*='/company/'], a[href*='/showcase/'], a[href*='/school/']";
  const CARD_PATHS = /^\/(pulse|newsletters|events|jobs\/view)\//;
  // Avatars, logos and reaction icons: never post media.
  const NOT_MEDIA = /profile-(displayphoto|framedphoto)|company-logo|school-logo|static\.licdn\.com|^data:/i;
  const MIN_MEDIA_WIDTH = 120;
  const FACE = /profile-(displayphoto|framedphoto)|company-logo|school-logo/i;
  const ACTIVITY_VERB = /\b(likes?|liked|loves?|loved|celebrates?|celebrated|supports?|supported|finds?|found|is curious|reacted|commented|replied|reposted|shared|contributed)\b/i;

  // --- Text helpers (pure) ---------------------------------------------------
  function tidyText(s) {
    return (s || "")
      .replace(/\r/g, "")
      .replace(/\u00a0/g, " ")
      .replace(/\bhashtag\s*(?=#)/g, "") // screen-reader prefix on legacy hashtags
      .replace(/\s*(…|\.\.\.)\s*(see\s+)?more\s*$/i, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function tidyName(s) {
    const first = (s || "").split("\n").map((l) => l.trim()).filter(Boolean)[0] || "";
    return first
      .replace(/^view\s+(.+?)['’]s?\s+(profile|link|graphic).*$/i, "$1")
      .replace(/\s*[•·]\s*(1st|2nd|3rd\+?|following|you)\b.*$/i, "")
      .replace(/,?\s+(verified|premium)( profile)?$/i, "")
      .trim();
  }

  // Splits text into [{ text, href? }], matching link labels in reading order.
  function linkify(text, links) {
    const out = [];
    let at = 0;
    for (const { text: label, href } of links) {
      if (!label) continue;
      const i = text.indexOf(label, at);
      if (i < 0) continue;
      if (i > at) out.push({ text: text.slice(at, i) });
      out.push({ text: label, href });
      at = i + label.length;
    }
    if (at < text.length) out.push({ text: text.slice(at) });
    return out;
  }

  // Reaction / comment / repost counts sit in the last lines before the action bar.
  function readCounts(lines) {
    const tail = lines.slice(-8);
    const find = (re) => {
      for (const l of tail) {
        const m = l.length < 80 && l.match(re);
        if (m) return m[1];
      }
      return null;
    };
    let reactions = null;
    for (const l of tail) {
      if (/^\d[\d.,]*\s?[km]?$/i.test(l)) reactions = l;
      const others = l.length < 100 && l.match(/\band (\d[\d.,]*[km]?) others?$/i);
      if (others) reactions = others[1];
    }
    return {
      reactions,
      comments: find(/(\d[\d.,]*[km]?)\s+comments?\b/i),
      reposts: find(/(\d[\d.,]*[km]?)\s+reposts?\b/i),
    };
  }

  const AGE = /(?:^|[\s•])(\d{1,3}\s?(?:mo|yr|y|w|d|h|m|s))\s*(?:•|$)/i;
  const AGE_LONG = /\b(\d{1,3})\s+(minute|hour|day|week|month|year)s?\s+ago\b/i;
  const SHORT_UNIT = { minute: "m", hour: "h", day: "d", week: "w", month: "mo", year: "y" };

  function readAge(header) {
    for (const l of header) {
      const long = l.match(AGE_LONG);
      if (long) return long[1] + SHORT_UNIT[long[2].toLowerCase()];
      const m = l.length < 60 && l.match(AGE);
      if (m) return m[1].replace(/\s/g, "");
    }
    return null;
  }

  // The author's headline: first descriptive line between the name and timestamp.
  function readHeadline(header, name) {
    const from = header.findIndex((l) => tidyName(l) === name);
    if (from < 0) return null;
    for (const l of header.slice(from + 1)) {
      if (AGE_LONG.test(l) || (l.length < 60 && AGE.test(l))) return null;
      if (tidyName(l) === name || tidyName(l) === "") continue;
      if (/^[•·\s]*(1st|2nd|3rd\+?)\b/i.test(l) || /^(\+?\s*follow|following|verified|premium|•)$/i.test(l)) continue;
      return l;
    }
    return null;
  }

  // Identity that survives LinkedIn re-creating the element for the same post.
  function keyFor(el, data) {
    const urn = [el.dataset.urn, el.dataset.id].find((u) => /^urn:li:activity:/.test(u || ""));
    if (urn) return urn;
    const lines = data.lines || [];
    if (!lines.length) return null;
    // Two lines: "Jane likes this" alone doesn't say whose post it is.
    return `${lines.slice(0, 2).join("|")}|${tidyText(data.commentary || lines.slice(1).join("\n")).slice(0, 160)}`;
  }

  // --- DOM reading -------------------------------------------------------------
  const textOf = (node) => node.innerText || node.textContent || "";

  function safeUrl(href) {
    try {
      const u = new URL(href, location.href);
      return /^https?:$/.test(u.protocol) ? u : null;
    } catch (_) {
      return null;
    }
  }
  const profilePath = (a) => ((safeUrl(a.getAttribute("href")) || {}).pathname || "").replace(/\/$/, "");

  function findAction(el, name) {
    const label = {
      like: /^(react like|unreact like|like$|like .+ post|reaction button state)/i,
      comment: /^comment/i,
    }[name];
    for (const b of el.querySelectorAll("button, [role='button']")) {
      if (label.test(b.getAttribute("aria-label") || "") || b.textContent.trim().toLowerCase() === name) return b;
    }
    return null;
  }

  function isLiked(button) {
    if (button.getAttribute("aria-pressed") === "true") return true;
    const label = button.getAttribute("aria-label") || "";
    return /^unreact/i.test(label) || /state:\s*(?!no\b)\w/i.test(label);
  }

  function findExpand(el, commentarySelector) {
    const text = el.querySelector(commentarySelector);
    if (!text) return null;
    const scope = text.parentElement && el.contains(text.parentElement) ? text.parentElement : text;
    return Array.from(scope.querySelectorAll("button, [role='button']"))
      .find((b) => /^(…|\.\.\.)?\s*(see\s+)?more$/i.test(b.textContent.trim())) || null;
  }

  function imageOf(img) {
    const src = [img.currentSrc, img.getAttribute("src"), img.dataset.delayedUrl]
      .find((s) => /^https:/.test(s || ""));
    if (!src) return null;
    return { src, alt: img.alt || "", w: img.naturalWidth || 0, h: img.naturalHeight || 0 };
  }

  // Profile photos in the header. In "Jane likes this" posts Jane's photo comes
  // first, so the author's is the first one after the activity line. LinkedIn
  // doesn't always link the photo to the same URL as the name, so a link match
  // alone isn't enough.
  function readFaces(el, { activity, actors, named, author, path, name, before }) {
    const faces = Array.from(el.querySelectorAll("img")).filter((i) => before(i) && FACE.test(i.currentSrc || i.src || ""));
    const follows = (a, b) => !!(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
    const linkPath = (i) => {
      const a = i.closest(PROFILE_LINK);
      return a ? profilePath(a) : null;
    };
    const altHas = (i, who) => !!who && (i.alt || "").includes(who);

    // Where the activity line ends: its last named person, or its verb text.
    let boundary = null;
    if (activity) {
      const actorLinks = named.filter((l) => l !== author && actors && actors.includes(l.name) && (!author || follows(author.a, l.a)));
      boundary = actorLinks.length ? actorLinks[actorLinks.length - 1].a : null;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        if (author && !follows(author.a, t)) break;
        if (ACTIVITY_VERB.test(t.nodeValue) && t.nodeValue.length < 160) {
          if (!boundary || follows(t, boundary)) boundary = t;
          break;
        }
      }
    }
    const authorFaces = boundary ? faces.filter((i) => follows(i, boundary)) : faces;
    const actorFaces = boundary ? faces.filter((i) => !follows(i, boundary)) : [];
    const pick = (list, who, whoPath) =>
      list.find((i) => whoPath && linkPath(i) === whoPath) || list.find((i) => altHas(i, who)) || list[0];

    const authorImg = pick(authorFaces, name, path);
    const actorName = actors && actors.split(/,| and /)[0].trim();
    const actorImg = actorFaces.length && pick(actorFaces, actorName, null);
    return {
      avatar: authorImg ? (imageOf(authorImg) || {}).src : null,
      actorAvatar: actorImg ? (imageOf(actorImg) || {}).src : null,
    };
  }

  function build(el, data, analysis, commentarySelector) {
    const like = findAction(el, "like");
    const beforeBar = (n) => !like || !!(n.compareDocumentPosition(like) & Node.DOCUMENT_POSITION_FOLLOWING);
    const precedes = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    const texts = Array.from(el.querySelectorAll(commentarySelector))
      .filter((n) => beforeBar(n) && !n.parentElement.closest(commentarySelector));
    const [main, quoted] = texts;

    // Author: first named profile link that isn't part of "Jane likes this".
    const activity = analysis.activityLine;
    // Only the people before the verb: "Jane commented on Sam's post" is by Sam.
    const actors = activity && activity.split(/\s(?=(?:likes?|liked|loves?|loved|celebrate[sd]?|support(?:s|ed)?|finds?|found|is curious|reacted|commented|replied|reposted|shared|was|were|contributed)\b)/i)[0];
    const profileLinks = Array.from(el.querySelectorAll(PROFILE_LINK)).filter(beforeBar);
    const named = profileLinks
      .map((a) => ({ a, name: tidyName(textOf(a)) }))
      .filter((l) => l.name && !/^[\d•]/.test(l.name));
    const inHeader = named.filter((l) => !main || precedes(l.a, main));
    const author = inHeader.find((l) => !actors || !actors.includes(l.name)) || inHeader[0];
    const name = author ? author.name : tidyName(analysis.header.find((l) => l !== activity));
    if (!name) return null;

    const path = author ? profilePath(author.a) : null;
    const { avatar, actorAvatar } = readFaces(el, {
      activity, actors, named, author, path, name,
      before: (n) => beforeBar(n) && (!main || precedes(n, main)),
    });

    const linksIn = (node) =>
      Array.from(node.querySelectorAll("a[href]"))
        .map((a) => ({ text: tidyText(textOf(a)), href: (safeUrl(a.getAttribute("href")) || {}).href }))
        .filter((l) => l.href);
    const segments = (node) => linkify(tidyText(textOf(node)), linksIn(node));

    // Reshared post inside this one.
    let quote = null;
    if (quoted) {
      const by = named.filter((l) => precedes(main, l.a) && precedes(l.a, quoted)).pop();
      quote = { name: by ? by.name : null, body: segments(quoted) };
    }

    // Article / external link card.
    let card = null;
    const cardImages = new Set();
    for (const a of el.querySelectorAll("a[href]")) {
      if (!beforeBar(a) || a.matches(PROFILE_LINK) || a.closest(commentarySelector)) continue;
      const url = safeUrl(a.getAttribute("href"));
      if (!url) continue;
      if (/(^|\.)linkedin\.com$/.test(url.hostname) && !CARD_PATHS.test(url.pathname)) continue;
      if (card && card.href !== url.href) continue;
      const lines = textOf(a).split("\n").map((l) => l.trim()).filter(Boolean);
      const img = a.querySelector("img");
      if (img) cardImages.add(img);
      card = card || { href: url.href, title: "", detail: "", image: null };
      if (!card.title && lines.length) [card.title, card.detail = ""] = lines;
      if (!card.image && img) card.image = imageOf(img);
    }
    if (card && !card.title) {
      card = null;
      cardImages.clear();
    }

    const images = [];
    for (const img of el.querySelectorAll("img")) {
      if (!beforeBar(img) || cardImages.has(img) || img.closest(commentarySelector)) continue;
      const found = imageOf(img);
      if (!found || NOT_MEDIA.test(found.src)) continue;
      const width = img.getBoundingClientRect().width;
      if (width && width < MIN_MEDIA_WIDTH) continue;
      if (!images.some((i) => i.src === found.src)) images.push(found);
    }

    const video = Array.from(el.querySelectorAll("video")).find(beforeBar);
    const flags = data.flags;
    // Things we can't faithfully redraw: offer a jump to the original instead.
    const embed = flags.hasVideo ? "video" : flags.hasDocument ? "document" : analysis.isPoll ? "poll" : null;
    const poster = video && safeUrl(video.poster) ? video.poster : null;

    const body = main ? segments(main) : [];
    const headlineEl = el.querySelector(".update-components-actor__description [aria-hidden='true']");
    return {
      name,
      profile: path ? `https://www.linkedin.com${path}/` : null,
      headline: (headlineEl && textOf(headlineEl).trim()) || readHeadline(analysis.header, name),
      avatar,
      age: readAge(analysis.header),
      activity: activity || null,
      actorAvatar,
      body: body.length || images.length || embed || card ? body : [{ text: tidyText(analysis.body) }],
      canExpand: !!findExpand(el, commentarySelector),
      quote,
      card,
      images,
      embed,
      poster,
      counts: readCounts(data.lines),
      canLike: !!like,
      liked: !!like && isLiked(like),
      canComment: !!findAction(el, "comment"),
    };
  }

  // Plain-text view for posts build() can't read.
  function fallback(data, analysis) {
    const header = analysis.header.filter((l) => l !== analysis.activityLine);
    const name = tidyName(header[0]) || "LinkedIn post";
    return {
      name, profile: null, headline: readHeadline(header, name), avatar: null, age: readAge(header),
      activity: analysis.activityLine, actorAvatar: null, body: [{ text: tidyText(analysis.body) }], canExpand: false,
      quote: null, card: null, images: [], embed: null, poster: null,
      counts: readCounts(data.lines || []), canLike: false, liked: false, canComment: false,
    };
  }

  const api = { build, fallback, keyFor, findAction, findExpand, tidyText, tidyName, linkify, readCounts, readAge, readHeadline };
  root.LFFPostView = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
