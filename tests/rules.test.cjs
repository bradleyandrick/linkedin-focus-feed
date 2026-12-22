// Run with: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const { DEFAULTS } = require("../linkedin-focus-feed/src/settings.js");
const { classify, analyze } = require("../linkedin-focus-feed/src/rules.js");

const S = (overrides = {}) => ({ ...DEFAULTS, ...overrides });
const post = (lines, flags = {}, commentary = null) => ({ lines, flags, commentary });

const connectionPost = (body) =>
  post(["Jane Doe", "• 1st", "Program Manager at Earth Genome", "2h •", ...body.split("\n")]);

test("keeps an ordinary post from a 1st-degree connection", () => {
  const p = connectionPost("Our team just wrapped field work on the watershed mapping project. Proud of everyone.");
  assert.deepEqual(classify(p, S()), []);
  assert.equal(analyze(p).authorType, "connection");
});

test("hides promoted and suggested posts", () => {
  assert.ok(classify(post(["Acme Corp", "12,345 followers", "Promoted", "Buy our thing"]), S()).includes("promoted"));
  assert.ok(classify(post(["Suggested", "Some Person", "• 3rd+", "Follow", "1d •", "hello"]), S()).includes("suggested"));
});

test("shows connection activity by default, even when the author is a stranger", () => {
  const p = post(["Jane Doe likes this", "Random Guru", "• 3rd+", "LinkedIn Top Voice", "Follow", "1d •", "Our new field study is out."]);
  assert.deepEqual(classify(p, S()), []);
  // Content filters still apply to activity posts.
  const hype = post(["Jane Doe commented on this", "Guru", "• 3rd+", "Follow", "1d •",
    "AI is changing everything 🚀 I used ChatGPT and AI agents to automate my workflow."]);
  assert.ok(classify(hype, S()).includes("aiHype"));
});

test("hides connection activity (likes / comments / reposts) when enabled", () => {
  for (const header of [
    "Jane Doe likes this",
    "Jane Doe and 12 others like this",
    "Jane Doe commented on this",
    "Jane Doe reposted this",
    "Jane Doe finds this insightful",
    "Jane Doe celebrates this",
  ]) {
    const r = classify(post([header, "Random Guru", "• 3rd+", "1d •", "My thoughts"]), S({ hideNetworkActivity: true }));
    assert.ok(r.includes("networkActivity"), header);
  }
});

test("author type: strangers and followed creators vs connections", () => {
  const stranger = post(["Big Name", "• 3rd+", "CEO | Speaker", "Follow", "3d •", "A post"]);
  assert.equal(analyze(stranger).authorType, "stranger");
  assert.ok(classify(stranger, S()).includes("stranger"));

  const followed = post(["Big Name", "• 2nd", "CEO", "3d •", "A post"]);
  assert.equal(analyze(followed).authorType, "followedPerson");
  assert.ok(classify(followed, S()).includes("followedPerson"));
  assert.deepEqual(classify(followed, S({ hideFollowedPeople: false })), []);
});

test("company pages are kept by default", () => {
  const page = post(["Earth Genome", "4,210 followers", "5h •", "We just released new open data on land use."]);
  assert.equal(analyze(page).authorType, "page");
  assert.deepEqual(classify(page, S()), []);
  assert.ok(classify(page, S({ hidePages: true })).includes("page"));
});

test("influencer headline hides non-connections but never 1st-degree", () => {
  const inf = post(["Guru", "• 2nd", "LinkedIn Top Voice | Helping founders scale to $10M", "1d •", "Hi"]);
  assert.ok(classify(inf, S({ hideFollowedPeople: false })).includes("influencer"));
  const conn = post(["Pal", "• 1st", "LinkedIn Top Voice", "1d •", "Hi"]);
  assert.ok(!classify(conn, S()).includes("influencer"));
});

test("AI hype from a connection is filtered; a passing mention is not", () => {
  const hype = connectionPost(
    "AI is changing everything 🚀\nI used ChatGPT and AI agents to automate my workflow.\nHere's how 👇"
  );
  assert.ok(classify(hype, S()).includes("aiHype"));
  const mention = connectionPost("We presented our land-cover model at the conference. Great discussions on AI ethics.");
  assert.ok(!classify(mention, S()).includes("aiHype"));
  assert.deepEqual(classify(hype, S({ contentFiltersSkipConnections: true })), []);
});

test("engagement bait and self-promo", () => {
  const bait = connectionPost("Unpopular opinion: meetings are dead.\nAgree?\n♻️ Repost to help your network");
  assert.ok(classify(bait, S()).includes("engagementBait"));
  const promo = connectionPost("Free guide to cold outreach — link in comments! DM me for a template.");
  assert.ok(classify(promo, S()).includes("selfPromo"));
});

test("life updates survive content filters", () => {
  const p = connectionPost("I'm happy to share that I'm starting a new position as Data Scientist at Acme! 🚀🔥 Agree?");
  assert.ok(!classify(p, S()).some((r) => ["engagementBait", "aiHype"].includes(r)));
});

test("hashtag spam", () => {
  const p = connectionPost("Big day #a #b #c #d #e #f");
  assert.ok(classify(p, S()).includes("hashtagSpam"));
});

test("jobs, polls, and other formats", () => {
  assert.ok(classify(connectionPost("We're hiring a GIS analyst!"), S()).includes("jobs"));
  assert.ok(classify(connectionPost("Which is better?\n1,204 votes"), S()).includes("polls"));
  const vid = { ...connectionPost("Watch this"), flags: { hasVideo: true } };
  assert.deepEqual(classify(vid, S()), []);
  assert.ok(classify(vid, S({ hideVideos: true })).includes("videos"));
});

test("allow lists override, block list hides", () => {
  const stranger = post(["Katharine Hayhoe", "• 3rd+", "Follow", "1d •", "New climate science paper"]);
  assert.deepEqual(classify(stranger, S({ allowAuthors: "Katharine Hayhoe" })), []);
  assert.deepEqual(classify(stranger, S({ allowKeywords: "climate" })), []);
  assert.ok(classify(connectionPost("Thinking about crypto today"), S({ blockKeywords: "crypto, nft" })).includes("blockKeyword"));
});

test("age filter", () => {
  const old = post(["Jane Doe", "• 1st", "3w •", "Old news"]);
  assert.equal(analyze(old).ageDays, 21);
  assert.ok(classify(old, S({ maxAge: "week" })).includes("age"));
  assert.deepEqual(classify(old, S({ maxAge: "month" })), []);
});

test("disabled and hide-feed modes", () => {
  const p = post(["Promoted", "Ad"]);
  assert.deepEqual(classify(p, S({ enabled: false })), []);
  assert.deepEqual(classify(connectionPost("hi"), S({ hideFeed: true })), ["feedPaused"]);
});

test("Premium upsell cards in the feed are hidden; ordinary posts are not", () => {
  const upsell = post([
    "Restart your free trial",
    "Bradley (Brad), unlock your full potential with LinkedIn Premium today",
    "Utkal and millions more use Premium",
  ]);
  assert.ok(classify(upsell, S()).includes("premium"));
  assert.ok(!classify(upsell, S({ hidePremium: false })).includes("premium"));
  const normal = connectionPost("Workshop next week to help early-career folks unlock your full potential in GIS.");
  assert.ok(!classify(normal, S()).includes("premium"));
});

test("Premium upsell regex matches the sidebar card copy", () => {
  const { PREMIUM_UPSELL } = require("../linkedin-focus-feed/src/rules.js");
  for (const t of ["Restart your free trial", "Try Premium for $0", "Utkal and millions more use Premium"]) {
    assert.ok(PREMIUM_UPSELL.test(t), t);
  }
  assert.ok(!PREMIUM_UPSELL.test("We use premium recycled materials"));
});
