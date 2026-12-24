// Reader stylesheet. Lives inside the reader's shadow root, so nothing here
// reaches LinkedIn's page and none of LinkedIn's CSS reaches the reader.
globalThis.LFFReaderStyles = `
:host { all: initial; }
* { box-sizing: border-box; margin: 0; padding: 0; }
[hidden] { display: none !important; }

.app, .back {
  --pine: #12372f;
  --pine-lift: #1c4c41;
  --pine-text: #e4f1ec;
  --pine-muted: #9dbdb2;
  --mint: #8ff0cf;
  --paper: #ffffff;
  --ink: #15231f;
  --muted: #5c6d67;
  --line: #dde6e2;
  --wash: #f0f5f3;
  --link: #0f6b51;
  font-family: "Avenir Next", "Segoe UI Variable Text", "Segoe UI", "Noto Sans", sans-serif;
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  .app, .back {
    --pine: #0c2620;
    --pine-lift: #18443a;
    --paper: #131917;
    --ink: #e6ece9;
    --muted: #98a8a2;
    --line: #29332f;
    --wash: #1c2421;
    --link: #7fdcbd;
  }
}

.app {
  position: fixed; inset: 0; z-index: 2147483646; color-scheme: light dark;
  display: grid; grid-template-columns: 320px minmax(0, 1fr);
  background: var(--paper); color: var(--ink);
  font-size: 18px; line-height: 1.6;
}
button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; text-align: left; }
a { color: var(--link); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; }
:focus-visible { outline: 2px solid var(--link); outline-offset: 3px; border-radius: 4px; }
.rail :focus-visible { outline-color: var(--mint); outline-offset: -2px; }

/* Index ------------------------------------------------------------------- */
.rail {
  display: flex; flex-direction: column; min-height: 0;
  background: var(--pine); color: var(--pine-text);
  font-size: 14px; line-height: 1.4;
}
.rail-top { padding: 24px 24px 16px; }
.rail-top h1 { font-size: 20px; font-weight: 700; line-height: 1.2; }
.tally { margin-top: 4px; color: var(--pine-muted); }
.tally summary { cursor: pointer; }
.tally ul { list-style: none; padding-top: 8px; }
.tally li { display: flex; justify-content: space-between; padding: 2px 0; font-variant-numeric: tabular-nums; }

.index { flex: 1; min-height: 0; overflow-y: auto; list-style: none; scrollbar-width: thin; scrollbar-color: var(--pine-lift) transparent; }
.index button {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 12px;
  width: 100%; padding: 10px 24px;
}
.index button:hover { background: rgba(255,255,255,.05); }
.index b { font-weight: 600; }
.index b, .index .gist { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.index .when, .index .gist { color: var(--pine-muted); }
.index .gist { grid-column: 1 / -1; }
.index .seen b { font-weight: 400; color: var(--pine-muted); }
.index button[aria-current] { background: var(--pine-lift); }
.index button[aria-current] b { font-weight: 600; color: #fff; }
.index button[aria-current] .gist, .index button[aria-current] .when { color: var(--pine-text); }

.rail-foot { padding: 16px 24px 20px; border-top: 1px solid var(--pine-lift); }
.rail-foot nav { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-bottom: 14px; }
.rail-foot a { color: var(--pine-text); text-decoration: none; padding: 4px 0; }
.rail-foot a:hover { text-decoration: underline; }
.exit { width: 100%; padding: 10px 14px; border-radius: 8px; background: var(--mint); color: #0c2620; font-weight: 600; text-align: center; }
.exit:hover { background: #b0f6de; }

/* Reading column ------------------------------------------------------------ */
.stream { overflow-y: auto; overscroll-behavior: contain; outline: none; }
.column { max-width: 712px; margin: 0 auto; padding: 24px 24px 40vh; }
.post { padding: 40px 32px 32px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
.via { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; color: var(--muted); font-size: 14px; line-height: 1.4; }
.via-face { flex: none; width: 24px; height: 24px; border-radius: 50%; object-fit: cover; background: var(--wash); }

.by { display: grid; grid-template-columns: 48px minmax(0, 1fr) auto; column-gap: 14px; align-items: center; margin-bottom: 20px; }
.face { width: 48px; height: 48px; border-radius: 12px; object-fit: cover; background: var(--wash); }
.face.blank { display: grid; place-items: center; color: var(--muted); font-weight: 600; }
.name { display: block; color: inherit; font-weight: 700; line-height: 1.3; text-decoration: none; }
a.name:hover { text-decoration: underline; }
.headline { color: var(--muted); font-size: 14px; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.age { align-self: start; color: var(--muted); font-size: 14px; line-height: 1.7; }

.body { white-space: pre-wrap; }
.body.short { font-size: 26px; line-height: 1.36; font-weight: 500; letter-spacing: -.01em; }
.more { margin-top: 8px; color: var(--link); font-weight: 600; }

.quote { margin-top: 20px; padding: 18px 20px; background: var(--wash); border-radius: 12px; font-size: 16px; }
.quote b { display: block; margin-bottom: 4px; }

.media { display: grid; gap: 6px; margin-top: 22px; border-radius: 12px; overflow: hidden; }
.media.many { grid-template-columns: 1fr 1fr; }
.media img { display: block; width: 100%; height: auto; max-height: 76vh; object-fit: contain; background: var(--wash); }
.media.many img { height: 240px; object-fit: cover; }

.card { display: block; margin-top: 22px; overflow: hidden; border: 1px solid var(--line); border-radius: 12px; color: inherit; text-decoration: none; }
.card:hover .card-title { text-decoration: underline; }
.card img { display: block; width: 100%; max-height: 320px; object-fit: cover; }
.card-text { padding: 14px 18px; }
.card-title { font-weight: 600; line-height: 1.35; }
.card-detail { color: var(--muted); font-size: 14px; }

.embed { display: block; position: relative; width: 100%; margin-top: 22px; padding: 18px 20px; border-radius: 12px; background: var(--wash); color: var(--link); font-weight: 600; overflow: hidden; }
.embed img { display: block; width: calc(100% + 40px); margin: -18px -20px 14px; max-height: 420px; object-fit: cover; }

.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 20px; margin-top: 20px; color: var(--muted); font-size: 15px; line-height: 1.4; }
.actions button { padding: 8px 0; font-weight: 600; font-variant-numeric: tabular-nums; }
.actions button:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.actions button[aria-pressed="true"] { color: var(--link); }
.actions .open { margin-left: auto; }

.tail { padding: 40px 32px; color: var(--muted); }
.tail h2 { color: var(--ink); font-size: 26px; line-height: 1.3; font-weight: 700; margin-bottom: 8px; }
.tail button { margin-top: 16px; padding: 10px 18px; border-radius: 8px; background: var(--pine); color: #fff; font-size: 15px; font-weight: 600; }

/* Shown over LinkedIn's own page while looking at an original post. */
.back {
  position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 2147483646;
  padding: 12px 22px; border-radius: 10px; background: var(--pine); color: #fff;
  font-size: 15px; line-height: 1.4; font-weight: 600; box-shadow: 0 6px 24px rgba(0,0,0,.28);
}
.back:hover { background: var(--pine-lift); }
.back:focus-visible { outline-color: var(--mint); }

@media (max-width: 860px) {
  .app { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .rail { flex-direction: row; align-items: center; justify-content: space-between; }
  .rail-top { padding: 12px 16px; }
  .rail-foot { padding: 12px 16px; border: 0; }
  .index, .rail-foot nav, .tally ul { display: none; }
  .exit { width: auto; padding: 8px 14px; }
  .column { padding: 0 0 30vh; }
  .post { padding: 28px 20px 24px; }
  .body.short { font-size: 22px; }
}
`;
