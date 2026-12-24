// Decides which posts to keep, from who posted them and who interacted with
// them. Nothing here judges what a post says.
//
//   keep:  posts by your connections, posts by people you follow, and anything
//          a connection or followed person reacted to, commented on or reposted
//   hide:  ads, suggestions, everyone else
//
// No DOM access: the content script extracts a plain "post" object, which keeps
// the rules testable in Node (see tests/rules.test.cjs).
(function (root) {
  "use strict";

  // LinkedIn Premium upsell copy. Used for in-feed cards and page-wide cards.
  const PREMIUM_UPSELL =
    /\b((re)?start your free trial|try (linkedin )?premium( for| free)?|retry premium|reactivate (linkedin )?premium|unlock your full potential|unlock .{0,40}with (linkedin )?premium|millions more use premium|get (linkedin )?premium|premium free trial|free month of premium)/i;

  const REASONS = {
    feedPaused: "Feed hidden",
    promoted: "Ad",
    suggested: "Suggested by LinkedIn",
    stranger: "Outside your network",
    page: "Company page",
    other: "Not a post from a person",
  };

  const RE = {
    promoted: /^(promoted|sponsored)(\s+by\s+.+)?$/i,
    suggested:
      /^(suggested(\s+for\s+you)?|recommended for you|recommended based on .+|jobs recommended for you|from your activity|popular (in|on|among|with) .+|based on your (profile|activity|interests)|trending .+|because you (follow|viewed|liked) .+|top picks for you|people you may know|news for you)$/i,
    activity:
      /\b(likes?|loves?|celebrates?|supports?|finds?|is curious about|commented on|replied to|reposted|was mentioned in|were mentioned in|contributed to)\s+(this|that|a comment|a post)\b/i,
    // Looser wording, only trusted above the author's name (see findActivity).
    activityAbove:
      /\b(?:(?:likes?|liked|loves?|loved|celebrates?|celebrated|supports?|supported|finds?|found|reacted to|commented on|replied to|reposted|shared)\s+(?:this|that|an?\s+(?:comment|post)|.{1,80}?['’]s?\s+(?:post|comment|repost|article|video|photo|update)\b)|(?:commented|reposted|replied)$)/i,
    degree: /(?:^|[\s•·])(1st|2nd|3rd\+?)(?=$|[\s•·,])/i,
    you: /(?:^|\s)[•·]\s*you$/i,
    following: /(?:^|[•·]\s*)following$/i,
    followButton: /^\+?\s*follow$/i,
    followers: /^[\d.,]+\s*[km]?\s+followers?$/i,
    age: /(?:^|\s|•)(\d{1,3})\s?(mo|yr|y|w|d|h|m|s)\s*(?:•|$)/i,
    ageLong: /\b(\d{1,3})\s+(minute|hour|day|week|month|year)s?\s+ago\b/i,
    pollLine: /^(\d[\d,]*\s+votes?|show results|you can see how people vote.*|\d+%)$/i,
  };

  const HEADER_LINES = 12;
  const isAge = (l) => RE.age.test(l) || RE.ageLong.test(l);

  // The lines above the post's own text. Labels are only trusted here, so
  // nothing someone writes in a post can affect whether it is shown.
  function readHeader(lines, commentary) {
    const opening = (commentary || "").split("\n").map((l) => l.trim()).find(Boolean);
    const bodyAt = opening ? lines.indexOf(opening, 1) : -1;
    if (bodyAt > 0) return lines.slice(0, Math.min(bodyAt, HEADER_LINES));
    const ageAt = lines.slice(0, HEADER_LINES).findIndex(isAge);
    return lines.slice(0, ageAt >= 0 ? ageAt + 2 : HEADER_LINES);
  }

  // "Jane Doe likes this", or null. LinkedIn sometimes splits it over several
  // lines ("Jane Doe" / "and 3 others" / "like this"), so everything above the
  // author's degree / follower / timestamp line is also read as one sentence.
  function findActivity(header) {
    const single = header.slice(0, 4).find((l) => l.length < 160 && RE.activity.test(l));
    const end = header.findIndex((l) =>
      RE.degree.test(l) || RE.following.test(l) || RE.followers.test(l) || RE.followButton.test(l) || isAge(l));
    if (end > 0) {
      const above = header.slice(0, end)
        .filter((l, i, all) => l !== all[i - 1] && !/^(feed post( number \d+)?|[•·])$/i.test(l));
      // Stop at the verb line so the author's own name isn't included.
      for (let n = 1; n <= above.length; n++) {
        const text = above.slice(0, n).join(" ").replace(/\s+,/g, ",");
        if (text.length < 240 && RE.activityAbove.test(text)) return text;
      }
    }
    return single || null;
  }

  // you | connection | following | stranger | page | none
  // LinkedIn shows a Follow button on anyone you neither follow nor know, so an
  // author without one is someone you follow.
  function readRelation(header, flags) {
    const has = (re) => header.some((l) => re.test(l));
    if (has(RE.you)) return "you";
    const degree = header.map((l) => l.match(RE.degree)).find(Boolean);
    if (degree && degree[1] === "1st") return "connection";
    if (flags.hasFollowButton || has(RE.followButton)) return "stranger";
    // People can show a follower count too, so trust the author link first.
    if (flags.authorIsCompany ?? (!degree && has(RE.followers))) return "page";
    if (flags.hasAuthor === false && !degree) return "none";
    return "following";
  }

  function analyze(post) {
    const lines = (post.lines || []).map((l) => l.trim()).filter(Boolean);
    const flags = post.flags || {};
    const header = readHeader(lines, post.commentary);
    return {
      header,
      body: post.commentary || lines.slice(header.length).join("\n"),
      // post.activityLine: remembered by the content script from an earlier read.
      activityLine: findActivity(header) || post.activityLine || null,
      relation: readRelation(header, flags),
      saysFollowing: header.some((l) => RE.following.test(l)),
      isPromoted: header.some((l) => RE.promoted.test(l)),
      isSuggested: header.some((l) => RE.suggested.test(l)),
      isPremiumUpsell: header.some((l) => PREMIUM_UPSELL.test(l)) && header.some((l) => /\bpremium\b/i.test(l)),
      isPoll: !!flags.hasPoll || lines.some((l) => RE.pollLine.test(l)),
    };
  }

  // Returns why a post is hidden, as a list of REASONS keys. Empty = keep.
  function classify(post, settings) {
    if (!settings.enabled) return [];
    if (settings.hideFeed) return ["feedPaused"];
    if (!(post.lines || []).length) return []; // still loading

    const a = analyze(post);
    if (a.isPromoted) return ["promoted"];
    if (a.activityLine || a.relation === "connection" || a.relation === "you") return [];
    if (a.isPremiumUpsell) return ["promoted"];
    if (a.isSuggested && !a.saysFollowing) return ["suggested"];
    if (a.relation === "stranger") return ["stranger"];
    if (a.relation === "none") return ["other"];
    if (a.relation === "page" && !settings.showPages) return ["page"];
    return [];
  }

  const api = { REASONS, PREMIUM_UPSELL, analyze, classify };
  root.LFFRules = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
