/** Sounds people make while thinking, which never belong in the text. */
const FILLERS = /(^|[\s,.!?])(?:u+m+|u+h+|e+r+m*|h+m+|m+h*m+)(?=[\s,.!?]|$)[,]?/gi;

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A light, predictable clean-up of what whisper heard: fillers out, the vocabulary spelled the
 * way it was saved, spaces tidied, sentences capitalised and ended. Never rewords. Pure.
 */
export function tidy(raw: string, vocabulary: string[]): string {
  let text = raw.replace(/\[[^\]]*\]|\([^)]*\)/g, ' '); // whisper's [BLANK_AUDIO], (music)…
  text = text.replace(FILLERS, '$1');
  // Vocabulary words are swapped for placeholders while the rest is tidied, so spacing and
  // capitals never touch them ("iPhone" stays iPhone at a sentence start, "std::vector" keeps its colons).
  vocabulary.forEach((term, i) => {
    text = text.replace(
      new RegExp(`(?<![\\w\\uE000\\uE001-])${literal(term)}(?![\\w\\uE000\\uE001-])`, 'gi'),
      `\uE000${i}\uE001`,
    );
  });
  text = text
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    // A comma or similar glued to the next word gets a space; a full stop doesn't (Node.js, 1.5).
    .replace(/([,!?;:])(?=[A-Za-z])/g, '$1 ')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/^[\s,.;:]+/, '')
    .trim();
  if (!text) return '';
  // Capitalise after a sentence end, but not after "e.g." or "i.e.".
  text = text.replace(
    /(^|(?<!\b[a-z]\.[a-z])[.!?]\s+)([a-z])/g,
    (_, before: string, letter: string) => before + letter.toUpperCase(),
  );
  text = text.replace(/\uE000(\d+)\uE001/g, (_, i: string) => vocabulary[Number(i)] ?? '');
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** whisper's initial prompt: the vocabulary, so it expects those words. Empty when there are none. Pure. */
export function vocabularyPrompt(vocabulary: string[]): string {
  return vocabulary.length ? `Vocabulary: ${vocabulary.join(', ')}.` : '';
}
