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
  for (const term of vocabulary) {
    text = text.replace(new RegExp(`(?<![\\w-])${literal(term)}(?![\\w-])`, 'gi'), term);
  }
  text = text
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    // A comma or similar glued to the next word gets a space; a full stop doesn't (Node.js, 1.5).
    .replace(/([,!?;:])(?=[A-Za-z])/g, '$1 ')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/^[\s,.;:]+/, '')
    .trim();
  if (!text) return '';
  text = text.replace(/(^|[.!?]\s+)([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase());
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** whisper's initial prompt: the vocabulary, so it expects those words. Empty when there are none. Pure. */
export function vocabularyPrompt(vocabulary: string[]): string {
  return vocabulary.length ? `Vocabulary: ${vocabulary.join(', ')}.` : '';
}
