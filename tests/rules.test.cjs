// Run with: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const { DEFAULTS } = require("../linkedin-focus-feed/src/settings.js");
const { classify, analyze, PREMIUM_UPSELL } = require("../linkedin-focus-feed/src/rules.js");

const S = (overrides = {}) => ({ ...DEFAULTS, ...overrides });
const post = (lines, flags = {}, commentary = null) => ({ lines, flags, commentary });
const by = (degree, body, { above = [], follow = false, headline = "Forester", ...flags } = {}) =>
  post([...above, "Sam Lee", degree, headline, "2h •", ...(follow ? ["Follow"] : []), ...body.split("\n")].filter(Boolean),
    { hasFollowButton: follow, hasAuthor: true, authorIsCompany: false, ...flags }, body);

// Everything the old content filters used to catch, plus header look-alikes.
const ANY_CONTENT = [
  "AI is changing everything 🚀\nI used ChatGPT and AI agents to automate my workflow.",
  "Unpopular opinion: meetings are dead.\nAgree?\n♻️ Repost",
  "Free guide, link in comments! DM me. #a #b #c #d #e #f",
  "We're hiring a GIS analyst!", "Which is better?\n1,204 votes",
  "Promoted", "Sponsored by Acme", "Suggested", "Follow", "Try Premium for free", "3rd+",
];

test("always keeps connections and people you follow, whatever they write", () => {
  for (const body of ANY_CONTENT) {
    assert.deepEqual(classify(by("• 1st", body), S()), [], `connection: ${body}`);
    assert.deepEqual(classify(by("• 2nd", body), S()), [], `followed: ${body}`);
    assert.deepEqual(classify(by("• Following", body), S()), [], `following label: ${body}`);
  }
  assert.deepEqual(classify(by("• 1st", "Hi", { headline: "LinkedIn Top Voice" }), S()), []);
  assert.deepEqual(classify(by("• 3rd+", "Hi", { headline: "12,345 followers" }), S()), []);
  assert.deepEqual(classify(by("• You", "My post"), S()), []);
});

test("always keeps what your network interacted with, whatever it says", () => {
  for (const body of ANY_CONTENT) {
    const p = by("• 3rd+", body, { above: ["Jane Doe likes this"], follow: true });
    assert.deepEqual(classify(p, S()), [], body);
  }
  const company = by(null, "News", { above: ["Jane Doe reposted this"], follow: true, authorIsCompany: true });
  assert.deepEqual(classify(company, S()), []);
});

test("hides strangers, ads and suggestions", () => {
  assert.deepEqual(classify(by("• 3rd+", "Hi", { follow: true }), S()), ["stranger"]);
  assert.deepEqual(classify(by(null, "Hi", { follow: true, authorIsCompany: true }), S({ showPages: true })), ["stranger"]);
  assert.deepEqual(classify(by("• 2nd", "Hi", { above: ["Suggested"] }), S()), ["suggested"]);
  assert.deepEqual(classify(post(["Acme Corp", "12,345 followers", "Promoted", "Buy our thing"]), S()), ["promoted"]);
  // "Jane follows Acme" on an ad isn't Jane interacting with the post.
  assert.deepEqual(classify(post(["Jane Doe follows Acme Corp", "Acme Corp", "12,345 followers", "Promoted", "Buy"]), S()), ["promoted"]);
  assert.deepEqual(classify(post(["Jane Doe likes this", "Acme Corp", "Promoted", "Buy"]), S()), ["promoted"]);
});

test("company pages you follow are hidden unless switched on", () => {
  const page = by(null, "New open data", { headline: "4,210 followers", authorIsCompany: true });
  assert.deepEqual(classify(page, S()), ["page"]);
  assert.deepEqual(classify(page, S({ showPages: true })), []);
});

test("modules without an author are hidden; posts still loading are not", () => {
  assert.deepEqual(classify(post(["Play today's games", "Zip"], { hasAuthor: false }), S()), ["other"]);
  assert.deepEqual(classify(post([], { hasAuthor: false }), S()), []);
  const upsell = post(["Restart your free trial", "Brad, unlock your full potential with LinkedIn Premium today"]);
  assert.deepEqual(classify(upsell, S()), ["promoted"]);
});

test("disabled and hide-feed modes", () => {
  assert.deepEqual(classify(post(["Acme", "Promoted", "Ad"]), S({ enabled: false })), []);
  assert.deepEqual(classify(by("• 1st", "hi"), S({ hideFeed: true })), ["feedPaused"]);
});

test("Premium upsell regex matches the sidebar card copy", () => {
  for (const t of ["Restart your free trial", "Try Premium for $0", "Utkal and millions more use Premium"]) {
    assert.ok(PREMIUM_UPSELL.test(t), t);
  }
  assert.ok(!PREMIUM_UPSELL.test("We use premium recycled materials"));
});

test("network activity is recognised however LinkedIn words or splits it", () => {
  for (const above of [
    ["Jane Doe likes this"], ["Jane Doe and 12 others like this"], ["Jane Doe celebrates this"],
    ["Jane Doe finds this insightful"], ["Jane Doe commented on this"], ["Jane Doe reposted this"],
    ["Jane Doe liked this"], ["Jane Doe reacted to this"], ["Jane Doe found this insightful"],
    ["Jane Doe reposted"], ["Jane Doe commented"], ["Jane Doe commented on Sam Lee’s post"],
    ["Jane Doe likes Sam Lee's comment on this"], ["Jane Doe likes", "this"], ["Jane Doe", "commented", "on this"],
    ["Feed post", "Jane Doe", "Jane Doe", "•", "likes this"],
    ["Jane Doe", ",", "Bob Ray", "and 3 others", "like this"],
  ]) {
    assert.deepEqual(classify(by("• 3rd+", "The burn went to plan.", { above, follow: true }), S()), [], above.join(" / "));
  }
});

test("a stranger's own words don't count as network activity", () => {
  for (const body of ["I found this great trail", "My boss likes this.", "We reposted", "Jane Doe likes this"]) {
    assert.deepEqual(classify(by("• 3rd+", body, { follow: true, headline: "Forester who supports forests" }), S()), ["stranger"], body);
  }
});

test("remembered activity keeps a redrawn post", () => {
  const p = by("• 3rd+", "Hi", { follow: true });
  assert.deepEqual(classify({ ...p, activityLine: "Jane Doe likes this" }, S()), []);
  assert.equal(analyze(p).activityLine, null);
});
