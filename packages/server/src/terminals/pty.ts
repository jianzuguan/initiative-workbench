import { spawn } from '@lydell/node-pty';
import type { SpawnPty } from './terminal-manager.ts';

/**
 * Real pseudo-terminals, running the user's login shell (`$SHELL`, else bash) with the server's
 * environment (including the app's env file), as if opened in a terminal window.
 */
export function createPtySpawner(env: NodeJS.ProcessEnv): SpawnPty {
  const shell = env.SHELL || '/bin/bash';
  return ({ cwd, cols, rows }) =>
    spawn(shell, [], { name: 'xterm-256color', cwd, cols, rows, env: { ...env, TERM: 'xterm-256color' } });
}
