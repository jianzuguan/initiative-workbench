import { describe, expect, it } from 'vitest';
import { nextStatus } from '../src/supervisor/status.ts';

describe('nextStatus', () => {
  it('follows a normal turn: idle → working → ready_for_review', () => {
    let status = nextStatus('idle', { type: 'status', status: 'running' });
    expect(status).toBe('working');
    status = nextStatus(status, { type: 'final', result: 'success' });
    expect(status).toBe('ready_for_review');
    expect(nextStatus(status, { type: 'status', status: 'idle' })).toBe('ready_for_review');
  });

  it('needs input on questions and permissions', () => {
    expect(nextStatus('working', { type: 'permission', requestId: 'p', toolName: 'Bash', input: {} })).toBe(
      'needs_input',
    );
    expect(nextStatus('working', { type: 'question', requestId: 'q', questions: [] })).toBe('needs_input');
  });

  it('fails on an error result, and goes idle after an interrupt', () => {
    expect(nextStatus('working', { type: 'final', result: 'error' })).toBe('failed');
    expect(nextStatus('working', { type: 'final', result: 'interrupted' })).toBe('idle');
  });

  it('marks only a mid-turn session as stopped', () => {
    expect(nextStatus('working', { type: 'status', status: 'stopped' })).toBe('stopped');
    expect(nextStatus('ready_for_review', { type: 'status', status: 'stopped' })).toBe('ready_for_review');
  });

  it('ignores content events', () => {
    expect(nextStatus('working', { type: 'text', messageId: 'm', text: 'x', fromSubagent: false })).toBe('working');
  });

  it('maps engine status events: requires_action needs input; idle ends a turn only mid-turn', () => {
    expect(nextStatus('idle', { type: 'status', status: 'requires_action' })).toBe('needs_input');
    expect(nextStatus('working', { type: 'status', status: 'idle' })).toBe('idle');
    expect(nextStatus('needs_input', { type: 'status', status: 'idle' })).toBe('idle');
    expect(nextStatus('needs_input', { type: 'status', status: 'stopped' })).toBe('stopped');
    expect(nextStatus('failed', { type: 'status', status: 'idle' })).toBe('failed');
    expect(nextStatus('idle', { type: 'status', status: 'stopped' })).toBe('idle');
  });
});
