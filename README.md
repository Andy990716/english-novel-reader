# English Novel Reader

Mobile-friendly English reading practice for *Wait, They’re All Real?* and *I Really Didn’t Mean to Control Them!*. Each book has its own reading progress and bookmarks, with bilingual vocabulary and display controls.

## Publish with GitHub Pages

The reader is a static site. It does **not** need Node.js, Render, Railway, environment variables, or a password.

1. If you use **GitHub Free**, go to **Settings → General → Danger Zone → Change repository visibility**, and set this repository to **Public**. The owner has confirmed permission to publish the translation. Note that this exposes repository files and git history publicly, not just the webpage. For GitHub Pro and eligible plans, private repository Pages publishing may also be available, although the website itself can still be publicly accessible.
2. In this repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Choose branch **main** and folder **/(root)**, then click **Save**.
5. GitHub Pages provides a live URL after publishing: **https://andy990716.github.io/english-novel-reader/**

The site entrypoint is `index.html`. Static files `styles.css`, `reader.js`, `chapters/catalog.js`, and `chapters/chapter-*.js` must remain in place. `.nojekyll` disables Jekyll processing.

## Update the novel

Draft the English translation in a temporary Markdown file. Use `#` for the chapter title, `##` for each section, and blank lines between paragraphs. An optional `### Vocabulary` block at the end of each section accepts bullet points in the reader’s existing `word (n.) 繁中意思` format. The shared dictionary and exam index are available automatically in new chapters. Use an optional `### Study` block with bullet-point IDs from `dictionary/study.json` for reusable part-of-speech, collocation and grammar notes. Each entry stores the term, its grammatical role, meaning and usage. The reader loads these notes when the section’s study panel opens.

```md
# Chapter Title

## Part 1 — Section Title

The first paragraph of the translation.

The second paragraph of the translation.

### Vocabulary
- at a glance (phr.) 一眼就能看出

### Study
- rely-on
```

From the repository root, run the command below with the target chapter number and draft path. Use `fate` for *I Really Didn’t Mean to Control Them!* or `faceless-mask` for *Wait, They’re All Real?*.

```sh
npm run chapters -- add fate 6 /tmp/chapter-6.md
npm run chapters -- check
```

The command writes the chapter data file and updates the catalog, chapter count and cache keys. If an illustration is available, put it in that book’s `images/` directory with the chapter filename, such as `fate/images/chapter-006.webp`. Run `npm run chapters` to refresh the website after editing a chapter file or adding art. Commit the generated changes to publish through GitHub Pages.

To add an optional chapter exercise, put `### Practice` at the end of the relevant Markdown section and add one JSON object per bullet. Copy `quote` exactly from one paragraph of that section. For a cloze, the reader blanks out the single occurrence of `answer` in the quote. For a comprehension or word-class question, add a `question` string to keep the whole quote visible. An optional `study` ID opens the existing study entry after the answer.

```md
### Practice
- {"kind":"文法","quote":"She managed to raise the sword.","answer":"to raise","distractors":["raising","raise","to raised"],"explanation":"manage 接 to + 原形動詞，表示設法做到。","study":"manage-to"}
```

Choose `詞性`, `搭配`, `文法` or `篇章` for `kind`. The chapter checker catches outdated quotes, duplicate choices and unknown study IDs. Drafts can omit exercises.

## Note about previous deployment services

The repository still contains older `server.js`, `package.json`, and `render.yaml` files from previous Render/Railway deployment experiments. **GitHub Pages ignores these files** and does not use the password authentication in `server.js`. This Pages website is public and should not be used to store secrets.

Original novel author: 无闩. English translation provided for reading practice. Publish only material you have rights to distribute.
