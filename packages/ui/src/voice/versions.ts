import type { Transcript } from '@iw/shared';

export type VersionKey = 'tidy' | 'raw' | 'polished';
export type Version = { key: VersionKey; label: string; text: string };

/**
 * The versions to choose from: Claude's polished one first when you asked for it, then the tidied
 * one (the usual pick), then the raw one only when it differs from the tidied one. Pure.
 */
export function transcriptVersions(transcript: Transcript, polished?: string): Version[] {
  const versions: Version[] = [];
  if (polished !== undefined) versions.push({ key: 'polished', label: 'Polished by Claude', text: polished });
  versions.push({ key: 'tidy', label: 'Tidied', text: transcript.tidy });
  if (transcript.raw.trim() !== transcript.tidy)
    versions.push({ key: 'raw', label: 'As heard', text: transcript.raw.trim() });
  return versions;
}

/** What to send to Claude for polishing: the tidied text, or what was heard if tidying left nothing. Pure. */
export const polishSource = (transcript: Transcript) => transcript.tidy || transcript.raw.trim();

/** Adds spoken text to what is already in a box, on a new line if the box has text. Pure. */
export function appendText(current: string, spoken: string): string {
  if (!current.trim()) return spoken;
  return `${current.replace(/\s+$/, '')}\n${spoken}`;
}
