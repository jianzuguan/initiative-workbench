import { describe, expect, it } from 'vitest';
import { spawnClaude } from '../../src/engines/claude-sdk/cli.ts';

/** Runs Node in place of Claude Code, so the wrapper is tested against a real process. */
const run = spawnClaude({ ...process.env, GREETING: 'hi' }, () => process.execPath);

function finished(child: ReturnType<typeof run>) {
  let output = '';
  child.onOutput((text) => {
    output += text;
  });
  return new Promise<{ code: number | null; error?: Error; output: string }>((resolve) => {
    child.onExit((code, error) => resolve({ code, error, output }));
  });
}

describe('spawnClaude', () => {
  it('passes the environment, gathers stdout and stderr, and reports the exit code', async () => {
    const child = run(['-e', 'console.log(process.env.GREETING); console.error("oops"); process.exit(3)']);
    const result = await finished(child);
    expect(result.code).toBe(3);
    expect(result.output).toContain('hi\n');
    expect(result.output).toContain('oops\n');
  });

  it('writes to the command, as a pasted sign-in code would be', async () => {
    const child = run([
      '-e',
      'process.stdin.once("data", (d) => { console.log("got " + d.toString().trim()); process.exit(0) })',
    ]);
    const done = finished(child);
    child.write('code#state\n');
    expect(await done).toMatchObject({ code: 0, output: 'got code#state\n' });
  });

  it('can be stopped', async () => {
    const child = run(['-e', 'setInterval(() => {}, 1000)']);
    const done = finished(child);
    child.kill();
    expect((await done).code).toBeNull();
    // Writing after it has gone is harmless.
    child.write('late\n');
  });

  it('reports a binary that cannot start, once', async () => {
    const missing = spawnClaude(process.env, () => '/nonexistent/claude')(['auth', 'status']);
    const exits: unknown[] = [];
    missing.onExit((code, error) => exits.push([code, error?.message]));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(exits).toEqual([[null, expect.stringContaining('ENOENT')]]);
  });
});
