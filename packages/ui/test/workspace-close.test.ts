import type { WorktreeClosePreview } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { closeSummary } from '../src/workspace/close.ts';

const preview = (more: Partial<WorktreeClosePreview> = {}): WorktreeClosePreview => ({
  worktree: {
    id: 'w',
    repoId: 'r',
    path: '/wt/app/feat',
    branch: 'feat',
    label: 'feat',
    createdByApp: true,
    createdAt: '1',
    removedAt: null,
  },
  deletesFolder: true,
  problems: [],
  sessions: [],
  ...more,
});

describe('closeSummary', () => {
  it('says the folder goes and the branch stays, with nothing to lose', () => {
    expect(closeSummary(preview())).toEqual({
      lines: ['Deletes the folder /wt/app/feat. The branch feat stays in the repo.', 'No sessions are working there.'],
      force: false,
    });
  });

  it('names the sessions it archives', () => {
    expect(closeSummary(preview({ sessions: [{ id: 's', title: 'Fix it' }] })).lines[1]).toBe(
      'Archives a session working there: Fix it.',
    );
    const two = [
      { id: 's', title: 'Fix it' },
      { id: 't', title: 'Test it' },
    ];
    expect(closeSummary(preview({ sessions: two })).lines[1]).toBe(
      'Archives 2 sessions working there: Fix it, Test it.',
    );
  });

  it('keeps a folder the workbench did not create', () => {
    expect(closeSummary(preview({ deletesFolder: false })).lines[0]).toBe(
      "Closes /wt/app/feat here. The folder stays: the workbench didn't create it.",
    );
  });

  it('warns about work that would be lost and asks for the force button', () => {
    expect(closeSummary(preview({ problems: ['2 uncommitted changes', '1 commit not pushed or merged'] }))).toEqual({
      lines: [
        'Deletes the folder /wt/app/feat. The branch feat stays in the repo.',
        'No sessions are working there.',
        'It has 2 uncommitted changes and 1 commit not pushed or merged. Deleting it loses them.',
      ],
      force: true,
    });
  });
});
