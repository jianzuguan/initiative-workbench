import type { InboxItem } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { inboxView } from '../src/inbox/view.ts';

const item = (id: string, type: InboxItem['type'], createdAt: string, more: Partial<InboxItem> = {}): InboxItem => ({
  id,
  sessionId: 's',
  type,
  summary: id,
  payload: { type: 'review' },
  state: 'open',
  snoozedUntil: null,
  research: null,
  createdAt,
  ...more,
});

describe('inboxView', () => {
  it('puts requests first, then errors, then reviews, oldest first within each', () => {
    const { open } = inboxView([
      item('review-old', 'review', '1'),
      item('error', 'error', '5'),
      item('permission', 'permission', '4'),
      item('question', 'question', '3'),
      item('review-new', 'review', '2'),
    ]);
    expect(open.map((i) => i.id)).toEqual(['question', 'permission', 'error', 'review-old', 'review-new']);
  });

  it('keeps snoozed items apart, soonest to wake first', () => {
    const { open, snoozed } = inboxView([
      item('late', 'question', '1', { state: 'snoozed', snoozedUntil: '9' }),
      item('now', 'review', '2'),
      item('soon', 'review', '3', { state: 'snoozed', snoozedUntil: '4' }),
      item('odd', 'review', '3', { state: 'snoozed', snoozedUntil: null }),
    ]);
    expect(open.map((i) => i.id)).toEqual(['now']);
    expect(snoozed.map((i) => i.id)).toEqual(['odd', 'soon', 'late']);
  });
});
