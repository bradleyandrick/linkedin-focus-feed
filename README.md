# LinkedIn Focus Feed

A Firefox (and Chrome) extension that turns your LinkedIn feed back into what it should be: **real updates from people you actually know**. That means community news, job changes and milestones, and honest business insight. It cuts influencers, "X liked this" activity, AI hot takes, engagement bait and ads.

Inspired by LinkOff, with a different focus: LinkOff hides *post types*. Focus Feed asks **who wrote this, and is it worth your time?**

## Features

### Whose posts you see
| Filter | Default | What it catches |
| --- | --- | --- |
| Connection activity | off (shown) | "Jane likes / commented on / reposted / finds this insightful". When shown, the post appears even if a stranger wrote it; content filters still apply |
| People outside your network | on | Authors with a **Follow** button: not connected, not followed |
| Followed, not connected | on | 2nd/3rd-degree creators you follow |
| Influencer-style authors | on | "Top Voice", "Helping founders scale…", coaches, ghostwriters (never hides 1st-degree) |
| Company & page posts | off | Pages you follow; kept by default for community and org news |
| Promoted, Suggested, Recommended | on | Ads and algorithm filler |

### Content quality
- **AI hype**: "How AI changed my workflow", ChatGPT tips, agentic everything. Scoring needs several signals, so a passing mention of AI is fine.
- **Engagement bait**: "Agree?", ♻️ repost, "comment YES", broetry hooks.
- **Self-promotion**: "link in comments", DM me, webinars, free guides.
- **Hashtag spam**.
- **Sensitivity**: Relaxed, Balanced or Strict.
- **Always keep life updates**: new jobs, promotions, anniversaries and milestones are never content-filtered.
- **Don't content-filter connections** (optional): apply the content filters only to people outside your network.

### Post types
Hiring and job posts, polls, videos, carousels, articles and newsletters, events, and posts older than a day, week or month.

### Your lists
- **Always show these people / pages**: overrides every filter.
- **Always show posts mentioning**: e.g. `climate`, `conservation`.
- **Hide posts mentioning**: your own blocklist.

### Display and page clean-up
- **Gentle mode**: filtered posts collapse into a faded strip that shows *why* each was filtered. Click one to reveal it. Turn gentle mode off to remove posts completely.
- **Wide mode**, **Sort by Recent**, **Hide the whole feed** (focus mode).
- Hide LinkedIn News, "Add to your feed", Premium upsells, sidebar ads, games, LinkedIn Learning promos and the messaging pop-up.
- Presets: *My network only*, *Balanced*, *Ads only*.
- A live count of what was filtered on the current page, broken down by reason.

All filtering happens locally in your browser. Nothing is sent anywhere.

## Install

### Firefox (140+)
1. Go to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `linkedin-focus-feed/manifest.json`.
3. Open the extension popup. If it shows **Allow on LinkedIn**, click it. Firefox treats MV3 host access as opt-in.

Temporary add-ons are removed when Firefox restarts. To keep it installed, run `npm run build`, then sign the zip through [AMO](https://addons.mozilla.org/developers/) as an unlisted add-on. Or use `npm run start:firefox` during development.

### Chrome / Edge / Brave
`chrome://extensions` → enable **Developer mode** → **Load unpacked** → choose the `linkedin-focus-feed` folder.

## How it works

```
linkedin-focus-feed/
  manifest.json
  src/settings.js     defaults, presets, popup schema, storage helpers (shared)
  src/rules.js        pure classifier: post text + flags → reasons to hide
  src/content.js      finds posts, extracts signals, applies hide/fade, page clean-up
  src/popup/          popup UI
tests/rules.test.cjs  classifier tests (npm test)
```

`content.js` reads each post's rendered text up to the Like/Comment/Repost bar, so comment threads never affect classification. It works out the author's relationship to you from the degree badge (`• 1st`), the Follow button and follower counts, then passes everything to `rules.js`. Selectors cover both LinkedIn's legacy DOM and its 2025+ DOM, and the classifier relies mostly on visible text, so it holds up better when LinkedIn renames CSS classes.

When LinkedIn changes its layout, the selectors at the top of `src/content.js` are the place to look. When a post gets misclassified, add a case to `tests/rules.test.cjs`.

## Development

```
npm test        # classifier tests
npm run lint    # Mozilla web-ext lint
```

Limitations: detection is English-only, and the AI-hype and bait word packs in `src/rules.js` are a matter of taste. Edit them freely.

## License

MIT License

Copyright (c) 2024

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
