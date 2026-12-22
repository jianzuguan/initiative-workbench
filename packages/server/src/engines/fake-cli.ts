// The fake engine's own command line, for a chat's terminal view in tests and when trying the UI:
// `node fake-cli.ts <transcripts folder> <conversation id>`. Each line typed is answered "You said: …",
// and both are saved to the conversation's transcript, as Claude Code saves its own.
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

/** One line of a fake transcript (JSONL). */
export type FakeLine = { uuid: string; role: 'user' | 'assistant'; text: string };

export function transcriptFile(folder: string, id: string): string {
  // The id names a file, so nothing in it may climb out of the folder.
  return join(folder, `${id.replace(/[^\w-]/g, '_')}.jsonl`);
}

function main(folder: string, id: string): void {
  mkdirSync(folder, { recursive: true });
  const file = transcriptFile(folder, id);
  const earlier = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).length : 0;
  const save = (role: FakeLine['role'], text: string) =>
    appendFileSync(file, `${JSON.stringify({ uuid: randomUUID(), role, text } satisfies FakeLine)}\n`);
  console.log(`Fake Claude Code, conversation ${id} (${earlier} earlier messages)`);
  const lines = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  lines.prompt();
  lines.on('line', (line) => {
    const text = line.trim();
    if (text) {
      save('user', text);
      const answer = `You said: ${text}`;
      save('assistant', answer);
      console.log(answer);
    }
    lines.prompt();
  });
}

if (process.argv[1] === import.meta.filename) {
  const [folder, id] = process.argv.slice(2);
  if (!folder || !id) {
    console.error('usage: fake-cli.ts <transcripts folder> <conversation id>');
    process.exit(2);
  }
  main(folder, id);
}
