# English Novel Reader

Mobile-friendly English reading practice for *Wait, They’re All Real?* and *Are You My Future Girlfriend, Too?*, alongside *I Really Didn’t Mean to Control Them!*. Each book has its own reading progress and bookmarks, with bilingual vocabulary and display controls.

## Publish with GitHub Pages

The reader is a static site. It does **not** need Node.js, Render, Railway, environment variables, or a password.

1. If you use **GitHub Free**, go to **Settings → General → Danger Zone → Change repository visibility**, and set this repository to **Public**. The owner has confirmed permission to publish the translation. Note that this exposes repository files and git history publicly, not just the webpage. For GitHub Pro and eligible plans, private repository Pages publishing may also be available, although the website itself can still be publicly accessible.
2. In this repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Choose branch **main** and folder **/(root)**, then click **Save**.
5. GitHub Pages provides a live URL after publishing: **https://andy990716.github.io/english-novel-reader/**

The bookshelf is `index.html`. The reading pages are `faceless-mask.html`, `fate/index.html`, and `future-girlfriend/index.html`. Static files `styles.css`, `reader.js`, `chapters/catalog.js`, and `chapters/chapter-*.js` must remain in place. `.nojekyll` disables Jekyll processing.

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

From the repository root, run the command below with the target chapter number and draft path. Use `fate` for *I Really Didn’t Mean to Control Them!*, `future-girlfriend` for *Are You My Future Girlfriend, Too?*, or `faceless-mask` for *Wait, They’re All Real?*.

To show a Traditional Chinese chapter title in the catalog alongside the English title, write `Title-Zh: 中文章名` immediately below the English title in the draft.

```sh
npm run chapters -- add fate 6 /tmp/chapter-6.md
npm run chapters -- check
```

The command writes the chapter data file and updates the catalog, chapter count and cache keys. If an illustration is available, put it in that book’s `images/` directory with the chapter filename, such as `fate/images/chapter-006.webp`. Run `npm run chapters` to refresh the website after editing a chapter file or adding art. Commit the generated changes to publish through GitHub Pages.

For Fate chapters 9 and later, include at least 10 different level 4–6 headwords in the prose, then mark them in their respective section’s vocabulary notes. Use the dictionary headword and level, the part of speech in the passage, and the Traditional Chinese meaning. For example, `overcome (v.t.) 克服；此處指克服實力落差（第 4 級）`. The chapter tool verifies the marked headwords, levels and section matches.

## Update character profiles

Edit `dictionary/characters.js` for names, alternate spellings and profile details. Keep each book’s entries together. Give each detail the first chapter that reveals it, and list the details in chapter order. Increment the `characters.js` version in both reader entry pages when updating this file.

## Render an audiobook chapter

The workflow automatically builds audiobooks for *Are You My Future Girlfriend, Too?* when its chapter prose or casting changes on `main`. It renders new or outdated chapters in parallel, checks each recording and its sentence timings against the latest chapter, then publishes the matching audio through GitHub Pages. The Actions tab also supports a manual run and retry. [Build chapter audiobooks workflow](.github/workflows/audiobooks.yml)

The [cast settings](scripts/audiobook-cast.json) assign Heart to the narrator, Michael to the male leads and Bella to the female leads. The generator looks for a named speaker or an established exchange. Ambiguous speech uses the narrator. For a specific chapter, add an exact paragraph, thought or quoted line under `lines`, using `book:chapter` and the Kokoro voice ID. Changes to the cast rebuild only the chapters whose audible assignments changed. These settings do not change the chapter prose.

For a local build, install `kokoro-onnx==0.6.1` in a Python 3.11–3.13 virtual environment and make FFmpeg with `libmp3lame` and `ffprobe` available. Download `kokoro-v1.0.int8.onnx` and `voices-v1.0.bin` from the [Kokoro ONNX v1.1 model release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.1) to `~/.local/share/novel-audiobook` or set `NOVEL_AUDIO_MODEL_DIR` to their directory.

```sh
# Add a new chapter from a draft and build its audiobook.
npm run audiobook -- future-girlfriend 7 --draft /tmp/chapter-7.md

# After editing existing chapter prose, rebuild its audiobook.
npm run audiobook -- future-girlfriend 3
```

The command renders and verifies one mono 48 kbps MP3, updates the sentence timings and catalogs, and runs the chapter check. A matching recording is reused as-is. Use `--rebuild` after changing the model files. Future builds reuse exact text and voice matches from a lossless cache and recalculate the sentence timings. The cache defaults to `~/.cache/novel-audiobook` or the equivalent XDG cache directory. Keep the cache outside commits. The catalog skips recordings that no longer match the prose until they are rebuilt.

The floating player follows the current sentence by default. Manual scrolling pauses automatic following for seven seconds after scrolling stops. Readers can return to the current sentence immediately or disable automatic following in the player’s options.

The book home shows the latest unfinished listening position with its chapter and paragraph. A chapter also shows its own saved paragraph on the resume button. Positions stay in the browser and apply to the matching version of the recording.

## Note about previous deployment services

The repository still contains older `server.js`, `package.json`, and `render.yaml` files from previous Render/Railway deployment experiments. **GitHub Pages ignores these files** and does not use the password authentication in `server.js`. This Pages website is public and should not be used to store secrets.

Original novel author: 无闩. English translation provided for reading practice. Publish only material you have rights to distribute.
