import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { chapterNarration, narrationVersion } from './audiobook-cast.mjs';

const book = 'future-girlfriend';
const makeChapter = (...paragraphs) => ({ id: 99, parts: [{ paragraphs, title: 'Scene' }] });
const voices = sentences => sentences.flatMap(sentence => sentence.pieces.map(piece => piece.voice));

test('uses the named actor for dialogue and keeps the narration in the same sentence cue', () => {
  const paragraph = '“All right,” Yunuo said.';
  const plan = chapterNarration(book, makeChapter(paragraph));
  assert.deepEqual(voices(plan.sentences), ['af_bella', 'af_heart']);
  assert.equal(plan.sentences[0].start, 0);
  assert.equal(plan.sentences[0].end, paragraph.length);
  assert.deepEqual(plan.sentences[0].pieces.map(piece => piece.text), ['All right,', 'Yunuo said.']);
});

test('assigns adjacent tags and leaves an unsupported exchange with the narrator', () => {
  const plan = chapterNarration(book, makeChapter(
    'Yunshen asked, “Can you hear me?”',
    '“Yes.”',
    '“How strange.”',
    '“It happens sometimes,” Yunuo answered.',
    'The book fell to the floor.',
    '“Does anyone have a pen?”',
  ));
  assert.deepEqual(voices(plan.sentences.filter(s => s.paragraph === 0)), ['af_heart', 'am_michael']);
  assert.deepEqual(voices(plan.sentences.filter(s => s.paragraph === 1)), ['af_bella']);
  assert.deepEqual(voices(plan.sentences.filter(s => s.paragraph === 2)), ['am_michael']);
  assert.deepEqual(voices(plan.sentences.filter(s => s.paragraph === 5)), ['af_heart']);
});

test('chapter three keeps the selected voices and vocabulary edits keep its narration revision', () => {
  const chapter = { id: 3, parts: [{ paragraphs: ['[Song Yunshen is pretty good-looking.]', 'Huh?'] }] };
  const plan = chapterNarration(book, chapter);
  assert.deepEqual(voices(plan.sentences), ['af_bella', 'am_michael']);
  chapter.parts[0].vocab = ['good-looking (adj.) 好看的'];
  assert.equal(narrationVersion(chapter), plan.source);
  assert.equal(chapterNarration(book, chapter).cast, plan.cast);
  chapter.parts[0].paragraphs[0] += ' She looked away.';
  assert.notEqual(narrationVersion(chapter), plan.source);
});

test('named dialogue exchanges in chapters four and nine keep both speakers', () => {
  const readChapter = id => {
    const raw = readFileSync(new URL(`../future-girlfriend/chapters/chapter-00${id}.js`, import.meta.url), 'utf8');
    return JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  };
  const [fourth, ninth] = [4, 9].map(id => chapterNarration(book, readChapter(id)).sentences.flatMap(s => s.pieces));
  assert(fourth.some(p => p.voice === 'am_michael' && p.text === 'What are you getting at?'));
  assert(fourth.some(p => p.voice === 'am_adam' && p.text === 'Finally figured it out, have you?'));
  assert(ninth.some(p => p.voice === 'af_nova' && p.text === 'Xiao Nuo?'));
  assert(ninth.some(p => p.voice === 'af_bella' && p.text === 'Why are you asking me that all of a sudden?'));
});

test('named messages keep their written label and assign the message to its author', () => {
  const plan = chapterNarration(book, makeChapter('[Song Yunshen: Go ahead.]'));
  assert.deepEqual(plan.sentences[0].pieces, [
    { text: 'Song Yunshen:', voice: 'af_heart' },
    { text: 'Go ahead.', voice: 'am_michael', speed: 0.88 },
  ]);
});

test('slows only character speech from chapter four, without changing the displayed sentence or narrator pace', () => {
  const paragraphs = ['Yunshen asked, “Are you coming?”', '“Sure,” Yunuo said.', 'She shut the door.'];
  const earlier = chapterNarration(book, { ...makeChapter(...paragraphs), id: 2 });
  const relaxed = chapterNarration(book, { ...makeChapter(...paragraphs), id: 4 });
  assert.equal(earlier.source, relaxed.source);
  assert.notEqual(earlier.cast, relaxed.cast);
  assert.deepEqual(earlier.sentences.flatMap(s => s.pieces).map(p => p.speed), [undefined, undefined, undefined, undefined, undefined]);
  assert.deepEqual(relaxed.sentences.flatMap(s => s.pieces).map(p => p.speed), [undefined, 0.88, 0.94, undefined, undefined]);
  assert.equal(relaxed.sentences[0].transition, 0.05);
  assert.equal(relaxed.sentences[1].transition, 0.05);
  assert.equal(relaxed.sentences[2].transition, undefined);
  assert.equal(earlier.sentences[0].transition, undefined);
});
