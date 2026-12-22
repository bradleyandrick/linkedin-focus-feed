// Pure post-classification logic. No DOM access here: the content script
// extracts a plain "post" object and this file decides whether to hide it.
// That keeps the rules testable in Node (see tests/rules.test.cjs).
(function (root) {
  // ---------------------------------------------------------------------------
  // Keyword packs. strong terms score 2, weak terms score 1.
  // Thresholds: strict 1, balanced 2, relaxed 3.
  // ---------------------------------------------------------------------------
  const PACKS = {
    aiHype: {
      strong: [
        "chatgpt", "gpt-4", "gpt-5", "genai", "gen ai", "generative ai", "prompt engineering",
        "ai agents", "agentic", "vibe coding", "vibe coded", "vibe-coded", "ai-first",
        "ai won't replace", "ai will replace", "ai is changing", "ai changed", "ai just",
        "using ai to", "ai tools", "ai tool", "prompts i use", "my ai workflow", "ai workflow",
        "claude code", "cursor ai", "copilot", "midjourney", "llm", "llms", "10x",
      ],
      weak: [
        "ai", "a.i.", "openai", "anthropic", "gemini", "claude", "automation", "automate",
        "workflow", "prompt", "prompts", "productivity", "future of work", "game changer",
        "game-changer", "disrupt", "hours a week", "in minutes", "replace", "superpower",
      ],
    },
    engagementBait: {
      strong: [
        "♻️", "repost to", "repost if", "repost this", "comment below", "comment \"", "comment '",
        "comment “", "drop a comment", "drop a \"", "follow me for", "follow for more", "hit follow",
        "hit the bell", "save this post", "save this for later", "like if you", "agree?",
        "let that sink in", "read that again", "tag someone", "who else", "p.s. follow",
        "ps: follow", "smash that", "type yes", "comment yes",
      ],
      weak: [
        "thoughts?", "unpopular opinion", "hot take", "nobody talks about", "no one talks about",
        "most people don't", "most people think", "here's the truth", "here's the thing",
        "here's what i learned", "here's why", "lessons i learned", "stop doing", "is dead",
        "i was wrong", "the secret", "mind-blowing", "mind blowing", "🧵", "👇", "👉", "🚀",
        "💡", "🔥", "✅", "❌", "this changed everything", "plot twist", "brutal truth",
        "hard truth", "the result?", "the best part?", "what's yours?",
      ],
    },
    selfPromo: {
      strong: [
        "link in comments", "link in the comments", "link in first comment", "link below",
        "dm me", "send me a dm", "book a call", "book a free", "free guide", "free template",
        "free checklist", "free playbook", "download the free", "grab your free", "limited spots",
        "spots left", "use code", "% off", "join my newsletter", "subscribe to my",
        "my new course", "my course", "enroll now", "waitlist",
      ],
      weak: [
        "webinar", "masterclass", "register now", "sign up now", "register here",
        "sign up here", "check out my", "my latest", "free", "newsletter", "cohort",
      ],
    },
    jobs: {
      strong: [
        "#hiring", "we're hiring", "we are hiring", "i'm hiring", "is hiring", "now hiring",
        "job opening", "job openings", "open role", "open roles", "open position",
        "open positions", "apply now", "apply here", "view job", "search open jobs",
        "jobs recommended for you", "#opentowork", "open to work",
      ],
      weak: [],
    },
    lifeUpdate: {
      strong: [
        "starting a new position", "started a new position", "new position as", "new role",
        "work anniversary", "years at", "year at", "promoted to", "i've been promoted",
        "i have been promoted", "joined the team", "joining the team", "i've joined",
        "i have joined", "my last day", "graduated", "graduation", "passed away",
        "in memory of", "retire", "retirement", "got married", "welcomed our", "new baby",
        "starting a new", "happy to share that i", "excited to share that i",
        "thrilled to share that i", "i'm starting", "earned a new certification",
        "completed my", "defended my", "new chapter",
      ],
      weak: [],
    },
  };

  // LinkedIn Premium upsell copy. Used for in-feed cards and page-wide cards.
  const PREMIUM_UPSELL =
    /\b((re)?start your free trial|try (linkedin )?premium( for| free)?|retry premium|reactivate (linkedin )?premium|unlock your full potential|unlock .{0,40}with (linkedin )?premium|millions more use premium|get (linkedin )?premium|premium free trial|free month of premium)/i;

  const THRESHOLDS = { strict: 1, balanced: 2, relaxed: 3 };
  const HASHTAG_LIMIT = { strict: 3, balanced: 5, relaxed: 8 };

  const REASONS = {
    feedPaused: "Feed hidden",
    promoted: "Promoted",
    premium: "Premium upsell",
    suggested: "Suggested",
    recommended: "Recommended",
    networkActivity: "Connection activity",
    stranger: "Outside your network",
    followedPerson: "Followed, not connected",
    page: "Company / page",
    influencer: "Influencer",
    jobs: "Hiring / jobs",
    polls: "Poll",
    videos: "Video",
    documents: "Carousel",
    articles: "Article / newsletter",
    events: "Event",
    age: "Older post",
    aiHype: "AI hype",
    engagementBait: "Engagement bait",
    selfPromo: "Self-promotion",
    hashtagSpam: "Hashtag spam",
    blockKeyword: "Blocked keyword",
  };

  // ---------------------------------------------------------------------------
  // Matching helpers
  // ---------------------------------------------------------------------------
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Word-boundary match for alphanumeric edges, plain substring otherwise
  // (emoji, punctuation-led terms like "#hiring" or "agree?").
  function termRegex(term) {
    const t = term.toLowerCase();
    const pre = /^[a-z0-9]/.test(t) ? "(?:^|[^a-z0-9])" : "";
    const post = /[a-z0-9]$/.test(t) ? "(?:$|[^a-z0-9])" : "";
    return new RegExp(pre + escapeRe(t) + post, "u");
  }

  const compiled = {};
  for (const [name, pack] of Object.entries(PACKS)) {
    compiled[name] = [
      ...pack.strong.map((t) => ({ term: t, re: termRegex(t), weight: 2 })),
      ...pack.weak.map((t) => ({ term: t, re: termRegex(t), weight: 1 })),
    ];
  }

  function scorePack(text, name) {
    let score = 0;
    const hits = [];
    for (const { term, re, weight } of compiled[name]) {
      if (re.test(text)) {
        score += weight;
        hits.push(term);
      }
    }
    return { score, hits };
  }

  // Normalize curly apostrophes so "we’re hiring" matches "we're hiring".
  const normalize = (s) => (s || "").toLowerCase().replace(/[‘’]/g, "'");

  function parseList(str) {
    return (str || "")
      .split(/[\n,]/)
      .map((s) => normalize(s).trim())
      .filter(Boolean);
  }

  function matchesAny(text, list) {
    return list.find((term) => termRegex(term).test(text)) || null;
  }

  // ---------------------------------------------------------------------------
  // Header parsing
  // ---------------------------------------------------------------------------
  const RE = {
    promoted: /^(promoted|sponsored)(\s+by\s+.+)?$/i,
    suggested: /^suggested(\s+for\s+you)?$/i,
    recommended:
      /^(recommended for you|recommended based on .+|jobs recommended for you|from your activity|popular (in|on|among|with) .+|based on your (profile|activity|interests)|trending .+|because you (follow|viewed|liked) .+|top picks for you|people you may know|news for you)$/i,
    activity:
      /\b(likes?|loves?|celebrates?|supports?|finds?|is curious about|commented on|replied to|reposted|was mentioned in|were mentioned in|contributed to)\s+(this|that|a comment|a post)\b/i,
    follows: /^[^.!?]{2,80}\s+follows?\s+[^.!?]{2,80}$/i,
    degree: /(?:^|[\s•·])(1st|2nd|3rd\+?)(?=$|[\s•·,])/i,
    followButton: /^\+?\s*follow$/i,
    following: /^following$/i,
    followers: /^[\d.,]+\s*[km]?\s+followers?$/i,
    influencer:
      /\b(top voice|linkedin top voice|influencer|content creator|keynote speaker|ghostwriter|ghost writer|thought leader|personal brand(ing)?|linkedin (coach|growth|strategist|expert)|growth hacker|serial entrepreneur|i help .{1,60} (grow|scale|build|land|get|make)|helping .{1,60} (grow|scale|build|land|get|make|10x)|\d+k\+? followers|[\d.]+m\+? followers|\d{2,3}k\+? (readers|subscribers|community))/i,
    age: /(?:^|\s|•)(\d{1,3})\s?(mo|yr|y|w|d|h|m|s)\s*(?:•|$)/i,
    ageLong: /\b(\d{1,3})\s+(minute|hour|day|week|month|year)s?\s+ago\b/i,
    pollLine: /^(\d[\d,]*\s+votes?|show results|you can see how people vote.*|\d+% )$/i,
  };

  const HEADER_LINES = 12;

  function analyze(post) {
    const lines = (post.lines || []).map((l) => l.trim()).filter(Boolean);
    const header = lines.slice(0, HEADER_LINES);
    const headerLower = header.map(normalize);
    const flags = post.flags || {};

    // Body: explicit commentary text when the content script found it,
    // otherwise everything after the "2h •" timestamp line.
    let body = post.commentary;
    if (!body) {
      const tsIndex = header.findIndex((l) => RE.age.test(l) || RE.ageLong.test(l));
      body = lines.slice(tsIndex >= 0 ? tsIndex + 1 : Math.min(4, lines.length)).join("\n");
    }

    let degree = null;
    for (const l of header) {
      const m = l.match(RE.degree);
      if (m) {
        degree = m[1].toLowerCase().startsWith("1") ? 1 : m[1].toLowerCase().startsWith("2") ? 2 : 3;
        break;
      }
    }

    const hasFollowButton = !!flags.hasFollowButton || header.some((l) => RE.followButton.test(l));
    const hasFollowersLine = header.some((l) => RE.followers.test(l));

    let authorType = "unknown";
    if (degree === 1) authorType = "connection";
    else if (hasFollowButton) authorType = "stranger";
    else if (degree === 2 || degree === 3) authorType = "followedPerson";
    else if (hasFollowersLine || flags.authorIsCompany) authorType = "page";

    let ageDays = null;
    const UNIT_DAYS = {
      s: 0, m: 0, minute: 0, h: 1 / 24, hour: 1 / 24, d: 1, day: 1, w: 7, week: 7,
      mo: 30, month: 30, y: 365, yr: 365, year: 365,
    };
    for (const l of header) {
      const m = l.match(RE.age) || l.match(RE.ageLong);
      if (m) {
        ageDays = parseInt(m[1], 10) * UNIT_DAYS[m[2].toLowerCase()];
        break;
      }
    }

    return {
      lines,
      header,
      headerText: headerLower.join("\n"),
      body,
      bodyText: normalize(body),
      fullText: normalize(lines.join("\n")),
      degree,
      authorType,
      ageDays,
      flags,
      isPromoted: header.some((l) => RE.promoted.test(l)) || !!flags.isPromoted,
      isSuggested: header.some((l) => RE.suggested.test(l)),
      isRecommended: header.some((l) => RE.recommended.test(l)),
      isNetworkActivity:
        header.slice(0, 4).some((l) => l.length < 160 && RE.activity.test(l)) ||
        header.slice(0, 2).some((l) => l.length < 120 && RE.follows.test(l) && !RE.age.test(l)),
      isInfluencer: header.some((l) => RE.influencer.test(l)),
      // Needs both the upsell copy and the word "Premium" so ordinary posts
      // ("unlock your full potential…") aren't mislabelled.
      isPremiumUpsell:
        lines.slice(0, 15).some((l) => l.length < 200 && PREMIUM_UPSELL.test(l)) &&
        lines.slice(0, 15).some((l) => /\bpremium\b/i.test(l)),
      isPoll: !!flags.hasPoll || lines.some((l) => RE.pollLine.test(l)),
    };
  }

  // ---------------------------------------------------------------------------
  // Classification: returns an array of reason keys (empty = keep).
  // ---------------------------------------------------------------------------
  function classify(post, settings) {
    const s = settings;
    if (!s.enabled) return [];
    const a = analyze(post);
    const reasons = [];

    if (s.hideFeed) return ["feedPaused"];

    const allowAuthors = parseList(s.allowAuthors);
    if (allowAuthors.length && matchesAny(a.headerText, allowAuthors)) return [];

    // --- Source ---------------------------------------------------------
    if (s.hidePromoted && a.isPromoted) reasons.push("promoted");
    if (s.hidePremium && a.isPremiumUpsell) reasons.push("premium");
    if (s.hideSuggested && a.isSuggested) reasons.push("suggested");
    if (s.hideRecommended && a.isRecommended) reasons.push("recommended");
    if (s.hideNetworkActivity && a.isNetworkActivity) reasons.push("networkActivity");

    // When connection activity is shown, a post surfaced by a connection's
    // like/comment/repost is let through regardless of who wrote it.
    const viaConnection = a.isNetworkActivity && !s.hideNetworkActivity;
    if (!viaConnection) {
      if (s.hideStrangers && a.authorType === "stranger" && !reasons.length) reasons.push("stranger");
      if (s.hideFollowedPeople && a.authorType === "followedPerson") reasons.push("followedPerson");
      if (s.hidePages && a.authorType === "page") reasons.push("page");
      if (s.hideInfluencers && a.isInfluencer && a.authorType !== "connection") reasons.push("influencer");
    }

    // --- Format ---------------------------------------------------------
    const f = a.flags;
    const jobs = scorePack(a.bodyText + "\n" + a.headerText, "jobs");
    if (s.hideJobs && (f.hasJobCard || jobs.score > 0)) reasons.push("jobs");
    if (s.hidePolls && a.isPoll) reasons.push("polls");
    if (s.hideVideos && f.hasVideo) reasons.push("videos");
    if (s.hideDocuments && f.hasDocument) reasons.push("documents");
    if (s.hideArticles && f.hasArticle) reasons.push("articles");
    if (s.hideEvents && f.hasEvent) reasons.push("events");

    const maxAgeDays = { day: 1, week: 7, month: 31 }[s.maxAge];
    if (maxAgeDays && a.ageDays != null && a.ageDays > maxAgeDays) reasons.push("age");

    // --- Content --------------------------------------------------------
    const blockKeywords = parseList(s.blockKeywords);
    if (blockKeywords.length && matchesAny(a.bodyText, blockKeywords)) reasons.push("blockKeyword");

    const allowKeywords = parseList(s.allowKeywords);
    const allowedByKeyword = allowKeywords.length && matchesAny(a.fullText, allowKeywords);
    const isLifeUpdate = s.keepLifeUpdates && scorePack(a.bodyText, "lifeUpdate").score > 0;
    const skipForConnection = s.contentFiltersSkipConnections && a.authorType === "connection";

    if (!allowedByKeyword && !isLifeUpdate && !skipForConnection) {
      const threshold = THRESHOLDS[s.sensitivity] || THRESHOLDS.balanced;
      if (s.filterAiHype && scorePack(a.bodyText, "aiHype").score >= threshold + 1) reasons.push("aiHype");
      if (s.filterEngagementBait && scorePack(a.bodyText, "engagementBait").score >= threshold) reasons.push("engagementBait");
      if (s.filterSelfPromo && scorePack(a.bodyText, "selfPromo").score >= threshold) reasons.push("selfPromo");
      if (s.filterHashtagSpam) {
        const tags = (a.body.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || []).length;
        if (tags >= (HASHTAG_LIMIT[s.sensitivity] || HASHTAG_LIMIT.balanced)) reasons.push("hashtagSpam");
      }
    }

    // An explicit "always show" keyword also rescues the post from source filters
    // other than ads.
    if (allowedByKeyword) return reasons.filter((r) => r === "promoted");
    return reasons;
  }

  const api = { PACKS, REASONS, PREMIUM_UPSELL, analyze, classify, scorePack, parseList };
  root.LFFRules = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
