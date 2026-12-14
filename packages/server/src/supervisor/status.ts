import type { EngineEventBody, SessionStatus } from '@iw/shared';

/** How one engine event moves a session's status. Pure, so the rules are easy to test and change. */
export function nextStatus(current: SessionStatus, body: EngineEventBody): SessionStatus {
  switch (body.type) {
    case 'status':
      if (body.status === 'running') return 'working';
      if (body.status === 'requires_action') return 'needs_input';
      // Only a session that was mid-turn counts as stopped; stopping an idle process changes nothing.
      if (current !== 'working' && current !== 'needs_input') return current;
      return body.status === 'stopped' ? 'stopped' : 'idle';
    case 'question':
    case 'permission':
      return 'needs_input';
    case 'final':
      return body.result === 'success' ? 'ready_for_review' : body.result === 'error' ? 'failed' : 'idle';
    default:
      return current;
  }
}
