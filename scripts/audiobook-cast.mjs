import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('./audiobook-cast.json', import.meta.url), 'utf8'));
const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 12);
const englishText = /[\p{L}\p{N}]/u;
const escape = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const narrationVersion = chapter => digest(chapter.parts.map(part => part.paragraphs));

function speakerPatterns(book) {
  const voices = new Map(Object.entries(config.books[book]).flatMap(([voice, names]) => names.map(name => [name.toLowerCase(), voice])));
  const names = Array.from(voices.keys()).sort((a, b) => b.length - a.length).map(escape).join('|');
  const name = `[“"]?(${names})\\b[”"]?`;
  const person = `[“"]?(${names}|he|she)\\b[”"]?`;
  const verb = '(?:said|asked|replied|answered|murmured|muttered|whispered|added|continued|called|shouted|snapped|protested|exclaimed|yelled|remarked|retorted|suggested|interrupted|sighed|thought|inquired|declared|commanded|joked|agreed|explained|repeated|chimed in|spoke|grunted|blurted|gasped|scoffed)';
  const action = '(?:smiled|scoffed|grinned|laughed|snickered|snorted|frowned|glared|nodded|hesitated|blinked|sneered|paused|shook|rolled|looked|took|let out|turned|lifted|raised|straightened|tilted|smirked|opened|rubbed|winced|flinched)';
  return {
    voice: value => voices.get(value?.toLowerCase()),
    before: new RegExp(`(?:^|[.!?;]\\s*|,\\s+)${person}\\s+(?:(?:\\w+ly|then)\\s+)?${verb}\\b[^.!?;“”"]{0,95}[:,—]\\s*$`, 'iu'),
    after: new RegExp(`^\\s*[,—]?\\s*(?:${person}\\s+(?:(?:\\w+ly|then)\\s+)?${verb}\\b|${verb}\\s+${person})`, 'iu'),
    actor: new RegExp(`(?:^|[.!?]\\s*|,\\s+)${person}\\s+(?:(?:\\w+ly|then)\\s+)?${action}\\b[^.!?]{0,100}[.!?]\\s*$`, 'iu'),
    subject: new RegExp(`(?:^|[.!?]\\s+|,\\s+)${name}(?:[’']s)?\\s+[\\p{L}]`, 'giu'),
  };
}

function findQuotes(text, patterns, overrides, context) {
  const override = Object.hasOwn(overrides, text) ? overrides[text] : undefined;
  if (typeof override === 'string') return [{ start: 0, end: text.length, voice: override }];
  const message = text.match(/^\[([^:\]]+):\s+/u);
  const messageVoice = message && patterns.voice(message[1]);
  if (messageVoice) return [{ start: message[0].length, end: text.length, voice: messageVoice }];
  const quotes = Array.from(text.matchAll(/“([^”]+)”|"([^"\n]+)"/gu))
    .filter(match => !patterns.voice(match[1] ?? match[2]))
    .map(match => ({ start: match.index, end: match.index + match[0].length }));
  for (let i = 0; i < quotes.length; i++) {
    const quote = quotes[i];
    const quotedText = text.slice(quote.start, quote.end);
    if (override && Object.hasOwn(override, quotedText)) {
      quote.voice = override[quotedText];
      continue;
    }
    if (Object.hasOwn(overrides, quotedText)) {
      quote.voice = overrides[quotedText];
      continue;
    }
    const left = text.slice(quotes[i - 1]?.end ?? 0, quote.start);
    const right = text.slice(quote.end, quotes[i + 1]?.start ?? text.length);
    const nearbyName = Array.from(left.matchAll(patterns.subject)).at(-1)?.[1];
    const focusVoice = patterns.voice(nearbyName) ?? context.voice;
    const resolve = subject => {
      const pronoun = subject?.toLowerCase();
      if (pronoun === 'he') return focusVoice?.startsWith('am_') ? focusVoice : undefined;
      if (pronoun === 'she') return focusVoice?.startsWith('af_') ? focusVoice : undefined;
      return patterns.voice(subject);
    };
    const before = resolve(left.match(patterns.before)?.[1]);
    const rightBelongsToNext = quotes[i + 1] && patterns.before.test(right) && /[.!?][”"]$/.test(quotedText);
    const afterTag = rightBelongsToNext ? undefined : (right || context.next).match(patterns.after);
    const after = resolve(afterTag?.[1] ?? afterTag?.[2]);
    const actor = resolve(left.match(patterns.actor)?.[1]);
    const leftTag = left.match(patterns.after);
    const continuation = leftTag && quotes[i - 1]?.voice === resolve(leftTag[1] ?? leftTag[2]) ? quotes[i - 1]?.voice : undefined;
    // A verb attached to the quotation outranks a nearby action. A conflict stays with the narrator.
    if (!before || !after || before === after) quote.voice = after ?? before ?? actor ?? continuation;
  }
  return quotes;
}

function attributePart(paragraphs, patterns, overrides) {
  const groups = paragraphs.map((text, i) => {
    const previous = paragraphs[i - 1] ?? '';
    // Do not carry a pronoun assignment across a change of paragraph unless the immediately preceding
    // narration establishes one named subject.
    const subjects = new Set(Array.from(previous.replace(/“[^”]+”|"[^"\n]+"/gu, ' ').matchAll(patterns.subject), match => patterns.voice(match[1])));
    const voice = subjects.size === 1 ? subjects.values().next().value : undefined;
    const next = paragraphs[i + 1] ?? '';
    return findQuotes(text, patterns, overrides, { voice, next: /[“”"]/.test(next) ? '' : next });
  });
  let anchor = -1;
  for (let i = 0; i < groups.length; i++) {
    const [quote] = groups[i];
    if (groups[i].length !== 1) {
      anchor = -1;
    } else if (quote.voice) {
      const left = groups[anchor]?.[0];
      // Only fill an unbroken alternating exchange with two different, established speakers.
      if (left && left.voice !== quote.voice && (i - anchor) % 2 === 1) {
        for (let j = anchor + 1; j < i; j++) groups[j][0].voice = (j - anchor) % 2 ? quote.voice : left.voice;
      }
      anchor = i;
    } else if (quote.start !== 0 || quote.end !== paragraphs[i].length) {
      anchor = -1;
    }
  }
  return groups;
}

function speechParts(text, start, end, quotes) {
  const parts = [];
  let offset = start;
  function append(from, to, voice) {
    const words = text.slice(from, to).trim().replace(/^[“"\[]+|[”"\]]+$/g, '').trim();
    if (englishText.test(words)) parts.push({ text: words, voice });
  }
  for (const quote of quotes) {
    if (!quote.voice || quote.end <= start || quote.start >= end) continue;
    const first = Math.max(start, quote.start);
    if (first > offset) append(offset, first, config.narrator);
    offset = Math.min(end, quote.end);
    append(first, offset, quote.voice);
  }
  if (offset < end) append(offset, end, config.narrator);
  return parts;
}

export function chapterNarration(book, chapter) {
  const patterns = speakerPatterns(book);
  const overrides = config.lines[book + ':' + chapter.id] ?? {};
  const sentences = [];
  // This book’s dialogue mix starts at chapter 4; leave older editions unchanged.
  const relaxedDialogue = book === 'future-girlfriend' && chapter.id >= 4;
  let paragraph = 0;
  for (const part of chapter.parts) {
    const quotes = attributePart(part.paragraphs, patterns, overrides);
    const partStart = sentences.length;
    for (const [i, prose] of part.paragraphs.entries()) {
      for (const { segment, index } of segmenter.segment(prose)) {
        const text = segment.trim();
        if (!englishText.test(text)) continue;
        const start = index + segment.length - segment.trimStart().length;
        const end = start + text.length;
        const pieces = speechParts(prose, start, end, quotes[i]);
        if (relaxedDialogue) {
          for (const piece of pieces) {
            if (piece.voice !== config.narrator) piece.speed = piece.voice.startsWith('am_') ? 0.88 : 0.94;
          }
        }
        const sentence = { paragraph, start, end, pieces, pause: 0.15 };
        // Shorten only the artificial gap between dialogue and attribution within a sentence.
        if (pieces.length > 1 && pieces.some(piece => piece.speed)) sentence.transition = 0.05;
        sentences.push(sentence);
      }
      if (sentences.at(-1)?.paragraph === paragraph) sentences.at(-1).pause = 0.30;
      paragraph++;
    }
    if (sentences.length > partStart) sentences.at(-1).pause = 0.60;
  }
  return { source: narrationVersion(chapter), cast: digest(['cast-mix-v1', sentences]), sentences };
}
