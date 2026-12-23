import { existsSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ClaudeSessions, parseReport, watchClaudeSessions } from '../src/terminals/claude-sessions.ts';

const report = (hook: object, cwd = '/proj') => `${cwd}\n${JSON.stringify(hook)}`;
const prompt = { session_id: 'c1', hook_event_name: 'UserPromptSubmit', prompt: 'two\nlines' };

describe('parseReport', () => {
  it('names the conversation once it has a transcript: at a prompt, or when resumed', () => {
    const conversation = { id: 'c1', cwd: '/proj' };
    expect(parseReport(report(prompt))).toEqual(conversation);
    const start = { session_id: 'c1', hook_event_name: 'SessionStart' };
    expect(parseReport(report({ ...start, source: 'resume' }))).toEqual(conversation);
    for (const source of ['startup', 'clear', undefined]) {
      expect(parseReport(report({ ...start, source }))).toBeUndefined();
    }
  });

  it('ignores what it cannot read', () => {
    for (const text of ['', 'nonsense', '/proj\n{', report({ ...prompt, session_id: 5 }), report(prompt, 'relative')]) {
      expect(parseReport(text)).toBeUndefined();
    }
    expect(parseReport(report({ session_id: 'c1', hook_event_name: 'Stop', source: 'resume' }))).toBeUndefined();
  });
});

describe('watchClaudeSessions', () => {
  let sessions: ClaudeSessions | undefined;
  afterEach(() => sessions?.close());

  function setup() {
    const folder = join(mkdtempSync(join(tmpdir(), 'iw-reports-')), 'reports');
    const seen: unknown[] = [];
    sessions = watchClaudeSessions(folder, (nodeId, conversation) => seen.push([nodeId, conversation]));
    return { folder, seen, sessions };
  }

  it('passes a report on as it lands, once, and deletes it', async () => {
    const { folder, seen } = setup();
    expect(statSync(folder).mode & 0o777).toBe(0o700);
    writeFileSync(join(folder, 'n1.77.tmp'), 'half');
    writeFileSync(join(folder, 'n1'), report(prompt));
    await vi.waitFor(() => expect(seen).toEqual([['n1', { id: 'c1', cwd: '/proj' }]]));
    expect(readdirSync(folder)).toEqual(['n1.77.tmp']);
  });

  it('can be asked to read a report at once, and does nothing without one', () => {
    const { folder, seen, sessions } = setup();
    sessions.check('n1');
    writeFileSync(join(folder, 'n1'), report(prompt));
    writeFileSync(join(folder, 'n2'), 'nonsense');
    sessions.check('n1');
    sessions.check('n1');
    sessions.check('n2');
    expect(seen).toHaveLength(1);
    expect(existsSync(join(folder, 'n2'))).toBe(false);
  });
});
