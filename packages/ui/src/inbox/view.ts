import type { InboxItem } from '@iw/shared';

/**
 * Splits the inbox into what needs you now and what is snoozed. Requests (questions and
 * permissions) come first, because a session is blocked until they are answered; then errors,
 * then reviews; oldest first within each. Pure.
 */
export function inboxView(items: InboxItem[]): { open: InboxItem[]; snoozed: InboxItem[] } {
  const rank = { question: 0, permission: 0, error: 1, review: 2 } as const;
  const byUrgency = (a: InboxItem, b: InboxItem) =>
    rank[a.type] - rank[b.type] || a.createdAt.localeCompare(b.createdAt);
  return {
    open: items.filter((i) => i.state === 'open').sort(byUrgency),
    snoozed: items
      .filter((i) => i.state === 'snoozed')
      .sort((a, b) => (a.snoozedUntil ?? '').localeCompare(b.snoozedUntil ?? '')),
  };
}
