# LinkedIn Focus Feed

A Firefox (and Chrome) extension that reduces your LinkedIn feed to **real people you chose**: your connections, people you follow, and the posts they interact with.

## What you see

| | |
| --- | --- |
| **Always shown** | Posts by your connections and by people you follow |
| **Always shown** | Anything they reacted to, commented on or reposted, whoever wrote it |
| **Hidden** | Ads, LinkedIn's suggestions, people outside your network, and promo modules |
| **Your choice** | Posts from company pages you follow (off by default) |

What a post *says* never affects whether it is shown. There are no keyword or topic filters to tune: if you don't want to see someone, unfollow them on LinkedIn.

## Features

### Focus mode
Turn on **Focus mode** in the popup to read the same filtered feed in a completely different full-page layout: an index of posts on the left, a single reading column on the right, and an end when nothing new passes your filters. Follows your system's light or dark setting.

- **Like** and **Show full post** press LinkedIn's own buttons for you.
- **Comment**, videos, documents and polls open on the original post. **Return to Focus Mode** brings you back to your place.
- Keys: `j` / `k` next and previous, `l` like, `o` open original.
- **Back to LinkedIn layout** turns it off.

### Display and page clean-up
- **Gentle mode**: filtered posts collapse into a faded strip that shows *why* each was filtered. Click one to reveal it. Turn gentle mode off to remove posts completely.
- **Sort by Recent**, **Hide the whole feed**.
- Hide LinkedIn News, "Add to your feed", Premium upsells, sidebar ads, games, LinkedIn Learning promos and the messaging pop-up.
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
  src/settings.js     defaults, popup schema, storage helpers (shared)
  src/rules.js        pure classifier: who posted / who interacted → keep or hide
  src/content.js      finds posts, extracts signals, applies hide/fade, page clean-up
  src/boot.js         early placeholder so Focus mode opens without a white flash
  src/post-view.js    reads a kept post into plain data for the reader
  src/reader.js       Focus mode: layout, navigation, loading more posts
  src/reader-styles.js  reader CSS (isolated in a shadow root)
  src/popup/          popup UI
tests/                classifier and post-reading tests (npm test)
```

`content.js` reads each post's rendered text up to the Like/Comment/Repost bar, so comment threads never affect classification. It works out the author's relationship to you from the degree badge (`• 1st`), the Follow button and follower counts, then passes everything to `rules.js`. Selectors cover both LinkedIn's legacy DOM and its 2025+ DOM, and the classifier relies mostly on visible text, so it holds up better when LinkedIn renames CSS classes.

When LinkedIn changes its layout, the selectors at the top of `src/content.js` are the place to look. When a post gets misclassified, add a case to `tests/rules.test.cjs`.

## Development

```
npm test        # unit tests
npm run lint    # Mozilla web-ext lint
```

Limitations: labels such as "likes this", "Promoted" and "1st" are matched in English only. LinkedIn doesn't label people you follow directly, so an author without a **Follow** button counts as followed.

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
