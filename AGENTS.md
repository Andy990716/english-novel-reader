# English novel translation

Whenever the narrative or dialogue mentions Qiu Qianluo’s age, render her age as twenty in the English edition.

Use natural B2–C1 English and favor vocabulary and collocations useful for Taiwan’s GSAT when they fit the scene. Preserve the original imagery, voice and cultural wordplay. Reuse spellings and recurring terms from the preceding chapter.

Draft the translation as plain Markdown in scratch. Run `npm run chapters -- add <fate|faceless-mask> <chapter-number> <draft.md>` from the repository root to create the chapter and update the website. The README has the draft format. The shared lookup already provides definitions and exam data, so use optional section glossaries for idioms, cultural references and context-specific meanings. Run `npm run chapters -- check` before publishing.

For GSAT-focused reading, use the optional `### Study` blocks to reference study entries already in `dictionary/study.json`. Highlight how the word or pattern is actually used in the passage, especially its part of speech and what can follow it. Add a shared entry only when the passage contains a useful point the bank does not yet cover.

Use `study.html` to review the shared bank. For sourced additions, add an optional fifth field with `kind` (`詞性`, `搭配`, `文法` or `篇章`) and `sources` (keys from `dictionary/study-sources.json`). Paraphrase explanations and write original examples. Set `exam` only to a verified answer key present in `dictionary/gsat.json`.

Build GSAT practice into the English prose itself. Consult the existing study bank for vocabulary, collocations, parts of speech, and grammar that fit a line’s meaning and voice. First compare the translation with the original paragraph by paragraph, including actions, imagery, jokes, narrative details, and pacing. Keep B2–C1 prose idiomatic and preserve the source’s level of detail. Section notes can explain patterns that already appear in the chapter.

For each new Fate chapter, select at least 10 distinct CEEC level 4–6 English headwords already used naturally in its English prose. Put the relevant part of speech and contextual Traditional Chinese meaning in the same section’s vocabulary notes, using the format `headword (v.t.) meaning（第 5 級）` with the level from the dictionary shards. Inflected forms count toward the same headword. Preserve character voice, scenes and plot when choosing words. Level labels identify vocabulary levels. Use an exam-answer label only for independently verified answers. The chapter tool checks this requirement for Fate chapters 9 onward.

## Chapter illustrations for Fate

When translating a new Fate chapter, generate one wide chapter illustration from an event in that chapter and publish it with the translation. Read the original scene and check earlier Fate images for character continuity and the established Japanese light-novel illustration style in a Western fantasy setting. Use confirmed descriptions where available. Gothes's face stays out of frame. Show him from behind, through his point of view or with only his hands in frame. Seti has waist-length platinum hair, golden eyes, paired obsidian horns and a dark dragon tail. Anda has snow-white hair and clear blue eyes. Render their clothing and environment for the specific scene. Keep character designs from the other books separate.

Make the characters fill most of the frame. Use close or medium shots, clear Japanese anime linework, and restrained cel shading. Keep scenery simple and use only the props and effects needed to read the scene at phone size. Avoid dense embroidery, ornate armor, busy backgrounds, and showers of particles.

Save the selected illustration as `fate/images/chapter-NNN.webp` with the chapter number padded to at least three digits. Check the image against the source, run `npm run chapters` to register it, and verify that it loads on the chapter page after deployment.

## Speaker handoff for Future Girlfriend audiobooks

Work identifies speakers from the Chinese source while translating or reviewing an English chapter. Codex's existing multi-voice Kokoro renderer consumes that handoff from `scripts/audiobook-cast.json`. Do not alter the reader-facing prose, quotation style, or line breaks merely to carry labels, and do not add character names to material that should be read aloud unchanged.

1. Pull the latest `main` and read the README audiobook section and `scripts/audiobook-cast.mjs`. Match each known speaker or viewpoint to the existing role-to-voice mapping in `books["future-girlfriend"]`; retain the same voice for that person across chapters.
2. After the English text is final, record exact English spans in `lines["future-girlfriend:<chapter>"]`. Use the full paragraph as a key for a standalone dialogue, thought or diary entry with one voice. For a paragraph mixing narration and dialogue or the same quotation with different speakers in different paragraphs, key by the exact paragraph and supply an object mapping the exact quoted spans, including quotation marks, to voice IDs. Leave narration to Heart and do not guess ambiguous speech. Preserve spoilers: do not name an unidentified voice in the UI, and review that voice selection does not reveal a deliberately hidden identity.
3. Inspect the ordered voice pieces via `npm run chapters -- narration future-girlfriend <chapter>` and run `npm run chapters -- check`. Commit the casting with the matching chapter. Use the existing **Build chapter audiobooks** workflow (or the README local command when needed) for synchronized MP3s, then verify the published audio and sentence timings.
