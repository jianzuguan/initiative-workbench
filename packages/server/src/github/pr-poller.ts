import type { WorkItem } from '@iw/shared';
import type { Db } from '../db/open.ts';
import { getRepo } from '../store/repos.ts';
import { listWorkItems, updateWorkItem } from '../store/work-items.ts';
import { type GhPr, PR_FIELDS, pickPr, prState } from './pr-state.ts';

/** Runs `gh` with these arguments in this folder and returns stdout. Injected so tests never call GitHub. */
export type GhRunner = (args: string[], cwd: string) => Promise<string>;

/**
 * Keeps each work item's PR number, URL and state in step with GitHub, through the `gh` CLI
 * (`gh pr list --head <branch>`, run in the repo's checkout so gh picks the repo from its remotes,
 * and finds PRs from forks too). Merged PRs are final and not checked again; closed ones are,
 * in case the branch gets a new PR.
 */
export class PrPoller {
  private readonly db: Db;
  private readonly gh: GhRunner;
  private readonly onChanged: () => void;
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(db: Db, gh: GhRunner, onChanged: () => void) {
    this.db = db;
    this.gh = gh;
    this.onChanged = onChanged;
  }

  /** Polls now and then every `minutes`. 0 turns polling off (refresh still works). */
  start(minutes: number): void {
    if (minutes <= 0) return;
    this.stopped = false;
    const poll = () => {
      this.pollAll().catch((error: unknown) => console.error('PR polling failed:', error));
    };
    poll();
    this.timer = setInterval(poll, minutes * 60_000);
    this.timer.unref();
  }

  /** Stops polling. A check already waiting on gh drops its answer, so nothing is written after shutdown. */
  stop(): void {
    this.stopped = true;
    clearInterval(this.timer);
  }

  /** Checks every work item whose PR isn't merged. One pass at a time. */
  pollAll(): Promise<void> {
    this.running ??= (async () => {
      let changed = false;
      for (const item of listWorkItems(this.db)) {
        if (this.stopped) return;
        if (item.prState === 'merged') continue;
        changed = (await this.check(item)) || changed;
      }
      if (changed && !this.stopped) this.onChanged();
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
      const out = await this.gh(
        ['pr', 'list', '--head', item.branch, '--state', 'all', '--limit', '20', '--json', PR_FIELDS],
        repo.path,
      );
      if (this.stopped) return false;
      const pr = pickPr(JSON.parse(out) as GhPr[]);
      const checkedAt = new Date().toISOString();
      if (!pr) {
        updateWorkItem(this.db, item.id, { prCheckedAt: checkedAt });
        return false;
      }
      const next = { prNumber: pr.number, prUrl: pr.url, prState: prState(pr) };
      updateWorkItem(this.db, item.id, { ...next, prCheckedAt: checkedAt });
      return next.prNumber !== item.prNumber || next.prUrl !== item.prUrl || next.prState !== item.prState;
    } catch (error) {
      console.error(`PR check failed for ${item.branch}:`, error instanceof Error ? error.message : error);
      return false;
    }
  }
}
