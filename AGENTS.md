# English novel translation

Whenever the narrative or dialogue mentions Qiu Qianluo’s age, render her age as twenty in the English edition.

Use natural B2–C1 English and favor vocabulary and collocations useful for Taiwan’s GSAT when they fit the scene. Preserve the original imagery, voice and cultural wordplay. Reuse spellings and recurring terms from the preceding chapter.

Draft the translation as plain Markdown in scratch. Run `npm run chapters -- add <fate|faceless-mask> <chapter-number> <draft.md>` from the repository root to create the chapter and update the website. The README has the draft format. The shared lookup already provides definitions and exam data, so use optional section glossaries for idioms, cultural references and context-specific meanings. Run `npm run chapters -- check` before publishing.

For GSAT-focused reading, use the optional `### Study` blocks to reference study entries already in `dictionary/study.json`. Highlight how the word or pattern is actually used in the passage, especially its part of speech and what can follow it. Add a shared entry only when the passage contains a useful point the bank does not yet cover.

Use `study.html` to review the shared bank. For sourced additions, add an optional fifth field with `kind` (`詞性`, `搭配`, `文法` or `篇章`) and `sources` (keys from `dictionary/study-sources.json`). Paraphrase explanations and write original examples. Set `exam` only to a verified answer key present in `dictionary/gsat.json`.

Build GSAT practice into the English prose itself. Consult the existing study bank for vocabulary, collocations, parts of speech, and grammar that fit a line’s meaning and voice. First compare the translation with the original paragraph by paragraph, including actions, imagery, jokes, narrative details, and pacing. Keep B2–C1 prose idiomatic and preserve the source’s level of detail. Section notes can explain patterns that already appear in the chapter.

When adding optional exercises, choose quotes from the finished chapter and test the language or inference in that scene. Use the README’s `### Practice` format and link existing study IDs when relevant. Check that only one choice fits before publishing.
