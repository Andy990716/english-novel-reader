import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const books = { 'faceless-mask': root, fate: resolve(root, 'fate') };
const chapterScript = 'window.NovelReader.registerChapter';
const checksum = text => createHash('sha256').update(text).digest('hex').slice(0, 12);
const chapterName = id => 'chapter-' + String(id).padStart(3, '0');
const nonempty = text => typeof text === 'string' && text.trim().length > 0;
const study = JSON.parse(readFileSync(resolve(root, 'dictionary/study.json'), 'utf8'));
const practiceKinds = new Set(['詞性', '搭配', '文法', '篇章']);

function validatePractice(part, label, prompts) {
  if (part.practice === undefined) return;
  if (!Array.isArray(part.practice)) throw new Error(label + ' needs a practice list.');
  for (const item of part.practice) {
    if (!item || !practiceKinds.has(item.kind) || !nonempty(item.quote) ||
        !nonempty(item.answer) || !nonempty(item.explanation) ||
        !Array.isArray(item.distractors) || item.distractors.length !== 3 || !item.distractors.every(nonempty) ||
        (item.question !== undefined && !nonempty(item.question)) ||
        (item.study !== undefined && !Object.hasOwn(study, item.study))) {
      throw new Error(label + ' has an incomplete practice question.');
    }
    const matches = part.paragraphs.filter(text => text.includes(item.quote));
    const choices = [item.answer, ...item.distractors].map(word => word.trim().toLowerCase());
    const id = JSON.stringify([item.quote, item.question, item.answer]);
    if (matches.length !== 1 || (!item.question && item.quote.split(item.answer).length !== 2) ||
        new Set(choices).size !== choices.length || prompts.has(id)) {
      throw new Error(label + ' has an ambiguous or duplicate practice question: ' + item.quote);
    }
    prompts.add(id);
  }
}

function validateChapter(chapter, id, label) {
  if (chapter?.id !== id || !nonempty(chapter.title) || !Array.isArray(chapter.parts) || !chapter.parts.length) {
    throw new Error(label + ' must contain chapter ' + id + ', a title and at least one section.');
  }
  const prompts = new Set();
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
    validatePractice(part, label + ' section ' + (index + 1), prompts);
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
  const chapter = { id, title: heading.slice(2).trim(), parts: [] };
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
    } else if (['### Vocabulary', '### Study', '### Practice'].includes(line)) {
      flushParagraph();
      list = line.slice(4).toLowerCase();
    } else if (list && line.startsWith('- ')) {
      const value = line.slice(2).trim();
      if (list === 'practice') {
        try { (section.practice ??= []).push(JSON.parse(value)); }
        catch { throw new Error(file + ' has an invalid practice row: ' + value); }
      } else {
        (section[list === 'vocabulary' ? 'vocab' : list] ??= []).push(value);
      }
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
    const chapter = readChapter(text, id, relative(root, file));
    const entry = { id, title: chapter.title, file: 'chapters/' + name + '?v=' + checksum(text) };
    const image = ['webp', 'png', 'jpg', 'jpeg', 'avif'].map(ext => chapterName(id) + '.' + ext).find(name => images.has(name));
    if (image) entry.image = 'images/' + image;
    return entry;
  }).sort((a, b) => a.id - b.id);

  const catalogText = 'window.NOVEL_CATALOG = ' + JSON.stringify(catalog, null, 2) + ';\n';
  const page = resolve(directory, 'index.html');
  const pageText = readFileSync(page, 'utf8');
  const catalogTag = /(<script src="chapters\/catalog\.js)(?:\?[^"]*)?("><\/script>)/g;
  const countLabel = /(<span id="countLabel">)[^<]*(<\/span>)/g;
  for (const pattern of [catalogTag, countLabel]) {
    if ([...pageText.matchAll(pattern)].length !== 1) throw new Error('Unexpected chapter markup in ' + relative(root, page));
  }
  const count = catalog.length + (catalog.length === 1 ? ' chapter' : ' chapters');
  return [
    [resolve(chapters, 'catalog.js'), catalogText],
    [page, pageText.replace(catalogTag, (_, start, end) => start + '?v=' + checksum(catalogText) + end)
      .replace(countLabel, (_, start, end) => start + count + end)]
  ];
}

function run(args) {
  let addition;
  const [command = 'sync', book, number, draft] = args;
  if (command === 'add' && args.length === 4 && Object.hasOwn(books, book) && /^[1-9]\d*$/.test(number) && Number.isSafeInteger(Number(number))) {
    const id = Number(number);
    const name = chapterName(id) + '.js';
    addition = { book, name, text: readDraft(readFileSync(draft, 'utf8'), id, draft) };
    addition.path = resolve(books[book], 'chapters', name);
    if (readdirSync(resolve(books[book], 'chapters')).includes(name) && readFileSync(addition.path, 'utf8') !== addition.text) {
      throw new Error(relative(root, addition.path) + ' already exists with different content.');
    }
  } else if (!['sync', 'check'].includes(command) || args.length > 1) {
    throw new Error('Usage: npm run chapters -- [sync | check | add <fate|faceless-mask> <chapter-number> <draft.md>]');
  }

  const planned = Object.entries(books).flatMap(([key, directory]) => planBook(directory, addition?.book === key ? addition : null));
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
