import type { Transcript } from '@iw/shared';

/** The versions to choose from, tidied first (the usual pick); the raw one only when it differs. Pure. */
export function transcriptVersions(transcript: Transcript): { key: 'tidy' | 'raw'; label: string; text: string }[] {
  const tidy = { key: 'tidy' as const, label: 'Tidied', text: transcript.tidy };
  if (transcript.raw.trim() === transcript.tidy) return [tidy];
  return [tidy, { key: 'raw' as const, label: 'As heard', text: transcript.raw.trim() }];
}

/** Adds spoken text to what is already in a box, on a new line if the box has text. Pure. */
export function appendText(current: string, spoken: string): string {
  if (!current.trim()) return spoken;
  return `${current.replace(/\s+$/, '')}\n${spoken}`;
}
