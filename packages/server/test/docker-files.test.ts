// biome-ignore-all lint/suspicious/noTemplateCurlyInString: these strings are compose.yaml variables, not templates.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repo = join(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(join(repo, path), 'utf8');

describe('Docker Compose files', () => {
  // Inside the image the server listens on every container interface (listenHost), so the
  // published port is the only thing keeping other machines out when there is no server token.
  it('publishes the port on this machine only', () => {
    const ports = read('compose.yaml')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^- "?[\d.]*:?\$?\{?[\w:-]*\}?:\d+"?$/.test(line));
    expect(ports).toEqual(['- "127.0.0.1:${IW_PORT:-4317}:4317"']);
  });

  it('marks the image as a container and starts the server as your user, not root', () => {
    expect(read('docker/Dockerfile')).toMatch(/^ENV IW_CONTAINER=1 /m);
    const entrypoint = read('docker/entrypoint.sh');
    expect(entrypoint).toMatch(/^exec setpriv --reuid="\$uid" --regid="\$gid" .*packages\/server\/src\/main\.ts$/m);
  });

  it('mounts the Claude login and keeps Claude Code settings inside it', () => {
    const compose = read('compose.yaml');
    expect(compose).toContain('- ${HOME}/.claude:${HOME}/.claude\n');
    expect(compose).toContain('CLAUDE_CONFIG_DIR: ${HOME}/.claude\n');
    expect(compose).toContain('HOME: ${HOME}\n');
  });
});
