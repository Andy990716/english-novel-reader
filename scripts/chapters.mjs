import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chapterNarration, narrationVersion } from './audiobook-cast.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const books = { 'faceless-mask': root, fate: resolve(root, 'fate'), 'future-girlfriend': resolve(root, 'future-girlfriend') };
const automaticAudiobook = 'future-girlfriend';
const chapterScript = 'window.NovelReader.registerChapter';
const checksum = text => createHash('sha256').update(text).digest('hex').slice(0, 12);
const chapterName = id => 'chapter-' + String(id).padStart(3, '0');
const nonempty = text => typeof text === 'string' && text.trim().length > 0;
const study = JSON.parse(readFileSync(resolve(root, 'dictionary/study.json'), 'utf8'));

function chapterAudio(directory, id, chapter) {
  const base = 'audio/' + chapterName(id);
  const timings = resolve(directory, base + '.json');
  if (!existsSync(timings)) return;
  const bytes = readFileSync(timings);
  const { source, audio, cast, cues, previous } = JSON.parse(bytes);
  if (source !== narrationVersion(chapter)) return;
  const recording = resolve(directory, base + '.mp3');
  if (!existsSync(recording) || checksum(readFileSync(recording)) !== audio || !Array.isArray(cues) || !cues.length) {
    throw new Error(relative(root, timings) + ' has no matching audio and sentence timings. Regenerate the recording.');
  }
  const entry = { src: base + '.mp3?v=' + audio, cues: base + '.json?v=' + checksum(bytes) };
  if (cast) entry.source = source;
  if (previous) entry.previous = Object.keys(previous);
  return entry;
}

function readAudioCandidate(path, plan) {
  try {
    const json = readFileSync(path + '.json');
    const timing = JSON.parse(json);
    if (timing.source !== plan.source || timing.cast !== plan.cast) return;
    const recording = readFileSync(path + '.mp3');
    const validCues = Array.isArray(timing.cues) && timing.cues.length === plan.sentences.length &&
      timing.cues.every((cue, i) => {
        const sentence = plan.sentences[i];
        return Array.isArray(cue) && cue.length === 4 && Number.isFinite(cue[0]) &&
          (i === 0 ? cue[0] === 0 : cue[0] > timing.cues[i - 1][0]) &&
          cue[1] === sentence.paragraph && cue[2] === sentence.start && cue[3] === sentence.end;
      });
    if (validCues && checksum(recording) === timing.audio) return { json, recording };
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
}

function* audioChapters(book) {
  const directory = books[book];
  const chapterDir = resolve(directory, 'chapters');
  for (const file of readdirSync(chapterDir).filter(name => /^chapter-\d+\.js$/.test(name))) {
    const id = Number(file.match(/\d+/)[0]);
    const chapter = readChapter(readFileSync(resolve(chapterDir, file), 'utf8'), id, relative(root, resolve(chapterDir, file)));
    yield { chapter, audioBase: relative(root, resolve(directory, 'audio', chapterName(id))) };
  }
}

function audioPlan(book) {
  const chapters = [];
  for (const { chapter, audioBase } of audioChapters(book)) {
    const plan = chapterNarration(book, chapter);
    if (!plan.sentences.length) continue;
    const voices = {};
    for (const sentence of plan.sentences) for (const { voice } of sentence.pieces) voices[voice] = (voices[voice] ?? 0) + 1;
    chapters.push({
      book, id: chapter.id, audioBase, source: plan.source, cast: plan.cast, voices,
      ready: Boolean(readAudioCandidate(resolve(root, audioBase), plan)),
    });
  }
  return chapters;
}

function importAudio(stage, book) {
  for (const { chapter, audioBase } of audioChapters(book)) {
    const incoming = resolve(stage, audioBase);
    if (!existsSync(incoming + '.json')) continue;
    const plan = chapterNarration(book, chapter);
    const output = resolve(root, audioBase);
    if (readAudioCandidate(output, plan)) continue;
    const recording = readAudioCandidate(incoming, plan);
    if (!recording) {
      console.log('Skipped changed or invalid recording: ' + book + ' ' + chapter.id);
      continue;
    }
    mkdirSync(resolve(output, '..'), { recursive: true });
    copyFileSync(incoming + '.mp3', output + '.mp3');
    copyFileSync(incoming + '.json', output + '.json');
    console.log('Imported ' + audioBase);
  }
}

function validateChapter(chapter, id, label) {
  if (chapter?.id !== id || !nonempty(chapter.title) || !Array.isArray(chapter.parts) || !chapter.parts.length) {
    throw new Error(label + ' must contain chapter ' + id + ', a title and at least one section.');
  }
  if (chapter.titleZh !== undefined && !nonempty(chapter.titleZh)) {
    throw new Error(label + ' has an empty or invalid Chinese title.');
  }
  for (const [index, part] of chapter.parts.entries()) {
    if (!nonempty(part?.title) || !Array.isArray(part.paragraphs) || !part.paragraphs.length ||
        !part.paragraphs.every(nonempty) || !Array.isArray(part.vocab) || !part.vocab.every(nonempty)) {
      throw new Error(label + ' has an incomplete section at position ' + (index + 1) + '.');
    }
    if (part.study !== undefined && (!Array.isArray(part.study) || !part.study.every(ref =>
      nonempty(ref) && Object.hasOwn(study, ref) && Array.isArray(study[ref]) &&
      (study[ref].length === 4 || study[ref].length === 5) && study[ref].slice(0, 4).every(nonempty)))) {
      throw new Error(label + ' has an unknown or invalid study entry in section ' + (index + 1) + '.');
    }
  }
}

function readChapter(text, id, file) {
  const match = text.trim().match(/^window\.NovelReader\.registerChapter\(([\s\S]+)\);$/);
  if (!match) throw new Error(file + ' must use ' + chapterScript + ' with JSON data.');
  let chapter;
  try {
    chapter = JSON.parse(match[1]);
  } catch (error) {
    throw new Error(file + ' has invalid chapter JSON: ' + error.message);
  }
  validateChapter(chapter, id, file);
  return chapter;
}

function readDraft(text, id, file) {
  const [heading, ...lines] = text.trim().split(/\r?\n/);
  if (!heading.startsWith('# ')) throw new Error(file + ' must begin with a chapter title using #.');
  const chapter = { id, title: heading.slice(2).trim() };
  if (lines[0]?.startsWith('Title-Zh:')) {
    chapter.titleZh = lines.shift().slice('Title-Zh:'.length).trim();
  }
  chapter.parts = [];
  let section, paragraph = [], list;

  function flushParagraph() {
    if (paragraph.length) section.paragraphs.push(paragraph.join(' '));
    paragraph = [];
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('## ')) {
      flushParagraph();
      section = { title: line.slice(3).trim(), paragraphs: [], vocab: [] };
      chapter.parts.push(section);
      list = undefined;
    } else if (!line) {
      flushParagraph();
    } else if (!section) {
      throw new Error(file + ' needs a ## section heading before the prose.');
    } else if (line === '### Vocabulary' || line === '### Study') {
      flushParagraph();
      list = line === '### Vocabulary' ? section.vocab : (section.study ??= []);
    } else if (list && line.startsWith('- ')) {
      list.push(line.slice(2).trim());
    } else if (list || /^#+ /.test(line)) {
      throw new Error(file + ' has an unexpected heading or list item: ' + line);
    } else {
      paragraph.push(line);
    }
  }
  flushParagraph();
  validateChapter(chapter, id, file);
  return chapterScript + '(' + JSON.stringify(chapter, null, 2) + ');\n';
}

let dictionary;

function validateFateVocabulary(chapter, file) {
  if (chapter.id < 9) return;
  dictionary ??= Object.assign(Object.create(null), ...Array.from('abcdefghijklmnopqrstuvwxyz', letter =>
    JSON.parse(readFileSync(resolve(root, 'dictionary', letter + '.json'), 'utf8'))));
  const selected = new Set();
  for (const part of chapter.parts) {
    const words = new Set((part.paragraphs.join(' ').toLowerCase().replaceAll('’', "'").match(/[a-z]+(?:[-'][a-z]+)*/g) ?? [])
      .map(word => typeof dictionary[word] === 'string' ? dictionary[word] : word));
    for (const note of part.vocab) {
      const badge = note.match(/（第 ([456]) 級）$/);
      if (!badge) continue;
      const headword = note.match(/^([a-z]+(?:-[a-z]+)*) \(/)?.[1];
      if (!headword || dictionary[headword]?.[0] !== Number(badge[1]) || !words.has(headword)) {
        throw new Error(file + ' has a GSAT note that does not match the dictionary and section prose: ' + note);
      }
      selected.add(headword);
    }
  }
  if (selected.size < 10) {
    throw new Error(file + ' needs 10 distinct level 4–6 GSAT headwords from its prose in the section vocabulary notes. Found ' + selected.size + '.');
  }
}

function planBook(directory, addition) {
  const chapters = resolve(directory, 'chapters');
  const names = readdirSync(chapters).filter(name => /^chapter-\d+\.js$/.test(name));
  if (addition && !names.includes(addition.name)) names.push(addition.name);
  const images = new Set(readdirSync(resolve(directory, 'images')));
  const ids = new Set();
  const catalog = names.map(name => {
    const id = Number(name.match(/\d+/)[0]);
    if (!Number.isSafeInteger(id) || id < 1 || ids.has(id) || name !== chapterName(id) + '.js') {
      throw new Error('Invalid or duplicate chapter filename in ' + relative(root, chapters) + ': ' + name);
    }
    ids.add(id);
    const file = resolve(chapters, name);
    const text = addition?.name === name ? addition.text : readFileSync(file, 'utf8');
    const label = relative(root, file);
    const chapter = readChapter(text, id, label);
    if (directory === books.fate) validateFateVocabulary(chapter, label);
    const entry = { id, title: chapter.title, file: 'chapters/' + name + '?v=' + checksum(text) };
    if (chapter.titleZh) entry.titleZh = chapter.titleZh;
    const image = ['webp', 'png', 'jpg', 'jpeg', 'avif'].map(ext => chapterName(id) + '.' + ext).find(name => images.has(name));
    if (image) entry.image = 'images/' + image;
    const audio = chapterAudio(directory, id, chapter);
    if (audio) entry.audio = audio;
    return entry;
  }).sort((a, b) => a.id - b.id);

  const catalogText = 'window.NOVEL_CATALOG = ' + JSON.stringify(catalog, null, 2) + ';\n';
  const page = resolve(directory, directory === root ? 'faceless-mask.html' : 'index.html');
  const pageText = readFileSync(page, 'utf8');
  const catalogTag = /(<script src="chapters\/catalog\.js)(?:\?[^"]*)?("><\/script>)/g;
  const countLabel = /(<span id="countLabel">)[^<]*(<\/span>)/g;
  for (const pattern of [catalogTag, countLabel]) {
    if ([...pageText.matchAll(pattern)].length !== 1) throw new Error('Unexpected chapter markup in ' + relative(root, page));
  }
  const count = catalog.length + (catalog.length === 1 ? ' chapter' : ' chapters');
  return {
    count: catalog.length,
    files: [
      [resolve(chapters, 'catalog.js'), catalogText],
      [page, pageText.replace(catalogTag, (_, start, end) => start + '?v=' + checksum(catalogText) + end)
        .replace(countLabel, (_, start, end) => start + count + end)]
    ]
  };
}

function prepareAddition(book, id, draft) {
  const name = chapterName(id) + '.js';
  const path = resolve(books[book], 'chapters', name);
  const text = readDraft(readFileSync(draft, 'utf8'), id, draft);
  if (existsSync(path) && readFileSync(path, 'utf8') !== text) {
    throw new Error(relative(root, path) + ' already exists with different content.');
  }
  return { book, name, path, text };
}

function run(args) {
  let addition;
  const [command = 'sync', book, number, draft] = args;
  const id = Number(number);
  const validTarget = Object.hasOwn(books, book) && /^[1-9]\d*$/.test(number) && Number.isSafeInteger(id);
  if (command === 'audiobook-plan' && (args.length === 1 || (args.length === 2 && Object.hasOwn(books, book)))) {
    console.log(JSON.stringify(audioPlan(book ?? automaticAudiobook)));
    return;
  }
  if (command === 'import-audio' && (args.length === 2 || (args.length === 3 && Object.hasOwn(books, number)))) {
    importAudio(resolve(book), number ?? automaticAudiobook);
    run(['sync']);
    return;
  }
  if (command === 'narration' && (args.length === 3 || args.length === 4) && validTarget) {
    const file = resolve(books[book], 'chapters', chapterName(id) + '.js');
    const text = draft ? prepareAddition(book, id, draft).text : readFileSync(file, 'utf8');
    const label = relative(root, file);
    const chapter = readChapter(text, id, label);
    if (book === 'fate') validateFateVocabulary(chapter, label);
    console.log(JSON.stringify(chapterNarration(book, chapter)));
    return;
  }
  if (command === 'add' && args.length === 4 && validTarget) {
    addition = prepareAddition(book, id, draft);
  } else if (!['sync', 'check'].includes(command) || args.length > 1) {
    throw new Error('Usage: npm run chapters -- [sync | check | audiobook-plan [book] | import-audio <directory> [book] | narration <book> <chapter-number> [draft.md] | add <book> <chapter-number> <draft.md>]');
  }

  const shelf = resolve(root, 'index.html');
  let shelfText = readFileSync(shelf, 'utf8');
  const planned = Object.entries(books).flatMap(([key, directory]) => {
    const { count, files } = planBook(directory, addition?.book === key ? addition : null);
    const shelfCount = new RegExp('(<span data-shelf-count="' + key + '">)[^<]*(</span>)', 'g');
    if ([...shelfText.matchAll(shelfCount)].length !== 1) throw new Error('Unexpected chapter count for ' + key + ' in index.html.');
    shelfText = shelfText.replace(shelfCount, (_, start, end) => start + count + ' 章' + end);
    return files;
  });
  planned.push([shelf, shelfText]);
  if (addition) {
    try {
      writeFileSync(addition.path, addition.text, { flag: 'wx' });
      console.log('Added ' + relative(root, addition.path));
    } catch (error) {
      if (error.code !== 'EEXIST' || readFileSync(addition.path, 'utf8') !== addition.text) throw error;
    }
  }

  const stale = planned.filter(([path, text]) => readFileSync(path, 'utf8') !== text);
  if (command === 'check' && stale.length) {
    throw new Error('Run npm run chapters to refresh: ' + stale.map(([path]) => relative(root, path)).join(', '));
  }
  for (const [path, text] of stale) {
    writeFileSync(path, text);
    console.log('Updated ' + relative(root, path));
  }
  if (!stale.length) console.log('Chapter data and catalogs are up to date.');
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
