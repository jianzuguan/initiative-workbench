import { SessionStatus, type StatusCounts } from '@iw/shared';

export function emptyCounts(): StatusCounts {
  return Object.fromEntries(SessionStatus.options.map((status) => [status, 0])) as StatusCounts;
}

/** Counts per status for `statuses`, plus every count in `children` (the node's descendants' roll-ups). */
export function rollup(statuses: SessionStatus[], children: StatusCounts[] = []): StatusCounts {
  const counts = emptyCounts();
  for (const status of statuses) counts[status] += 1;
  for (const child of children) for (const status of SessionStatus.options) counts[status] += child[status];
  return counts;
}
