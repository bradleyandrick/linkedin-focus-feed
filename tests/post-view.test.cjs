// Text helpers behind the reader view. Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const V = require("../linkedin-focus-feed/src/post-view.js");
const { analyze } = require("../linkedin-focus-feed/src/rules.js");

test("tidyText strips LinkedIn artefacts but keeps paragraphs", () => {
  assert.equal(V.tidyText("One\n\n\n\nTwo hashtag\n#climate\n… more"), "One\n\nTwo #climate");
  assert.equal(V.tidyText("We need to do more"), "We need to do more");
});

test("tidyName removes degree, badges and alt-text wording", () => {
  assert.equal(V.tidyName("Jane Doe • 1st\nProgram Manager"), "Jane Doe");
  assert.equal(V.tidyName("View Jane Doe’s profile"), "Jane Doe");
  assert.equal(V.tidyName("Jane Doe, Verified"), "Jane Doe");
  assert.equal(V.tidyName("• 1st"), "");
});

test("linkify keeps all text and links labels in order", () => {
  const parts = V.linkify("See a and a again", [{ text: "a", href: "x" }, { text: "a", href: "y" }, { text: "gone", href: "z" }]);
  assert.equal(parts.map((p) => p.text).join(""), "See a and a again");
  assert.deepEqual(parts.filter((p) => p.href).map((p) => p.href), ["x", "y"]);
});

test("readCounts finds reactions, comments and reposts", () => {
  assert.deepEqual(V.readCounts(["Body", "1,204", "18 comments • 3 reposts"]), { reactions: "1,204", comments: "18", reposts: "3" });
  assert.equal(V.readCounts(["Body", "Jane Doe and 41 others"]).reactions, "41");
  assert.deepEqual(V.readCounts(["Just text"]), { reactions: null, comments: null, reposts: null });
});

test("header parsing: age and headline", () => {
  const header = ["Jane Doe", "• 1st", "Program Manager at Earth Genome", "2h • Edited", "Body text"];
  assert.equal(V.readAge(header), "2h");
  assert.equal(V.readAge(["Jane Doe", "3 days ago"]), "3d");
  assert.equal(V.readHeadline(header, "Jane Doe"), "Program Manager at Earth Genome");
  assert.equal(V.readHeadline(["Jane Doe", "• 1st", "2h •", "Body text"], "Jane Doe"), null);
});

test("keyFor: prefers the post URN, and separates authors sharing the same text", () => {
  const el = (dataset = {}) => ({ dataset });
  assert.equal(V.keyFor(el({ urn: "urn:li:activity:7" }), { lines: ["x"] }), "urn:li:activity:7");
  const via = (author) => V.keyFor(el(), { lines: ["Jane Doe likes this", author], commentary: "Same text" });
  assert.notEqual(via("A"), via("B"));
  assert.equal(V.keyFor(el(), { lines: [] }), null);
});

test("analyze exposes the connection-activity line", () => {
  assert.equal(analyze({ lines: ["Jane Doe likes this", "Sam Lee", "• 2nd"] }).activityLine, "Jane Doe likes this");
  assert.equal(analyze({ lines: ["Sam Lee", "• 1st", "2h •", "Hi"] }).activityLine, null);
});

test("fallback view keeps the post's text and author", () => {
  const data = { lines: ["Jane Doe likes this", "Sam Lee • 2nd", "Forester", "2h •", "Field day."], flags: {}, commentary: "Field day." };
  const v = V.fallback(data, analyze(data));
  assert.equal(v.name, "Sam Lee");
  assert.equal(v.activity, "Jane Doe likes this");
  assert.equal(v.body[0].text, "Field day.");
  assert.equal(v.canLike, false);
});
