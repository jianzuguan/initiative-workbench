import type { SessionGit, StoredEvent } from '@iw/shared';

/** What the row under the prompt box shows for the branch: undefined while loading, null outside git. Pure. */
export function branchLabel(git: SessionGit | undefined): string | null | undefined {
  if (!git) return undefined;
  if (git.branch) return git.branch;
  return git.detachedAt ? `detached at ${git.detachedAt}` : null;
}

/** Tokens in a short form: 950, 12k, 1.2M. Pure. */
export function shortTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens);
  if (tokens < 1_000_000) return `${Math.round(tokens / 1000)}k`;
  return `${Number((tokens / 1_000_000).toFixed(1))}M`;
}

/**
 * How full the context window is, from the latest `context` event ("45k / 200k · 23%"); null
 * before any turn has reported it. Pure.
 */
export function contextLabel(events: StoredEvent[]): string | null {
  const latest = events.findLast((event) => event.body.type === 'context')?.body;
  if (latest?.type !== 'context' || latest.maxTokens <= 0) return null;
  const percent = Math.round((latest.usedTokens / latest.maxTokens) * 100);
  return `${shortTokens(latest.usedTokens)} / ${shortTokens(latest.maxTokens)} · ${percent}%`;
}
