import type { WorkItem } from '@iw/shared';
import type { Db } from '../db/open.ts';
import { getRepo } from '../store/repos.ts';
import { listWorkItems, updateWorkItem } from '../store/work-items.ts';
import { type GhPull, type GhReview, pickPull, prState } from './pr-state.ts';

/** Runs `gh` with these arguments in this folder and returns stdout. Injected so tests never call GitHub. */
export type GhRunner = (args: string[], cwd: string) => Promise<string>;

/**
 * Keeps each work item's PR number, URL and state in step with GitHub, through the `gh` CLI
 * (`gh api`, run in the repo's checkout so `{owner}/{repo}` come from its remote).
 * Merged and closed PRs are final and not checked again.
 */
export class PrPoller {
  private readonly db: Db;
  private readonly gh: GhRunner;
  private readonly onChanged: () => void;
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(db: Db, gh: GhRunner, onChanged: () => void) {
    this.db = db;
    this.gh = gh;
    this.onChanged = onChanged;
  }

  /** Polls now and then every `minutes`. 0 turns polling off (refresh still works). */
  start(minutes: number): void {
    if (minutes <= 0) return;
    void this.pollAll();
    this.timer = setInterval(() => void this.pollAll(), minutes * 60_000);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  /** Checks every work item whose PR isn't merged or closed. One pass at a time. */
  pollAll(): Promise<void> {
    this.running ??= (async () => {
      let changed = false;
      for (const item of listWorkItems(this.db)) {
        if (item.prState === 'merged' || item.prState === 'closed') continue;
        changed = (await this.check(item)) || changed;
      }
      if (changed) this.onChanged();
    })().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /** Checks one work item now. Returns the updated item, or undefined if it doesn't exist. */
  async refresh(id: string): Promise<WorkItem | undefined> {
    const item = listWorkItems(this.db).find((w) => w.id === id);
    if (!item) return undefined;
    if (await this.check(item)) this.onChanged();
    return listWorkItems(this.db).find((w) => w.id === id);
  }

  /** Returns whether anything visible changed. Failures (no gh, no network, no PR yet) leave the item as it was. */
  private async check(item: WorkItem): Promise<boolean> {
    const repo = getRepo(this.db, item.repoId);
    if (!repo) return false;
    try {
      const head = encodeURIComponent(`{owner}:${item.branch}`).replace('%7Bowner%7D', '{owner}');
      const pulls = JSON.parse(
        await this.gh(['api', `repos/{owner}/{repo}/pulls?head=${head}&state=all&per_page=100`], repo.path),
      ) as GhPull[];
      const pull = pickPull(pulls);
      const checkedAt = new Date().toISOString();
      if (!pull) {
        updateWorkItem(this.db, item.id, { prCheckedAt: checkedAt });
        return false;
      }
      const reviews =
        pull.state === 'open' && !pull.draft
          ? (JSON.parse(
              await this.gh(['api', `repos/{owner}/{repo}/pulls/${pull.number}/reviews?per_page=100`], repo.path),
            ) as GhReview[])
          : [];
      const next = { prNumber: pull.number, prUrl: pull.html_url, prState: prState(pull, reviews) };
      updateWorkItem(this.db, item.id, { ...next, prCheckedAt: checkedAt });
      return next.prNumber !== item.prNumber || next.prUrl !== item.prUrl || next.prState !== item.prState;
    } catch (error) {
      console.error(`PR check failed for ${item.branch}:`, error instanceof Error ? error.message : error);
      return false;
    }
  }
}
