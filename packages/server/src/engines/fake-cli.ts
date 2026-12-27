// The fake engine's own command line, standing in for `claude` in terminals, in tests and when trying the UI:
// `node fake-cli.ts <transcripts folder> [--settings <file>] [--resume <conversation id>]`. Each line typed is answered
// "You said: …", and both are saved to the conversation's transcript, as Claude Code saves its own. It runs the
// settings file's SessionStart and UserPromptSubmit hooks as Claude Code does. "/exit" leaves.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';

/** One line of a fake transcript (JSONL). */
export type FakeLine = { uuid: string; role: 'user' | 'assistant'; text: string };

export function transcriptFile(folder: string, id: string): string {
  // The id names a file, so nothing in it may climb out of the folder.
  return join(folder, `${id.replace(/[^\w-]/g, '_')}.jsonl`);
}

type Hooks = Record<string, { hooks: { command: string }[] }[]>;

function main(folder: string, id: string, resuming: boolean, settings: string | undefined): void {
  mkdirSync(folder, { recursive: true });
  const file = transcriptFile(folder, id);
  const earlier = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).length : 0;
  const save = (role: FakeLine['role'], text: string) =>
    appendFileSync(file, `${JSON.stringify({ uuid: randomUUID(), role, text } satisfies FakeLine)}\n`);
  const hooks: Hooks = settings ? JSON.parse(readFileSync(settings, 'utf8')).hooks : {};
  const fire = (event: string, more: object) => {
    const input = JSON.stringify({ session_id: id, cwd: process.cwd(), hook_event_name: event, ...more });
    for (const hook of (hooks[event] ?? []).flatMap((entry) => entry.hooks)) {
      execFileSync('sh', ['-c', hook.command], { input, env: { ...process.env, CLAUDE_PROJECT_DIR: process.cwd() } });
    }
  };
  fire('SessionStart', { source: resuming && earlier ? 'resume' : 'startup' });
  console.log(`Fake Claude Code, conversation ${id} (${earlier} earlier messages)`);
  const lines = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  lines.prompt();
  lines.on('line', (line) => {
    const text = line.trim();
    if (text === '/exit') {
      lines.close();
      return;
    }
    if (text) {
      fire('UserPromptSubmit', { prompt: text });
      save('user', text);
      const answer = `You said: ${text}`;
      save('assistant', answer);
      console.log(answer);
    }
    lines.prompt();
  });
}

if (process.argv[1] === import.meta.filename) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { settings: { type: 'string' }, resume: { type: 'string' } },
  });
  const [folder] = positionals;
  if (!folder) {
    console.error('usage: fake-cli.ts <transcripts folder> [--settings <file>] [--resume <conversation id>]');
    process.exit(2);
  }
  main(folder, values.resume ?? randomUUID(), values.resume !== undefined, values.settings);
}
