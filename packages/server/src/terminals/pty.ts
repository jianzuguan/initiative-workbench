import { spawn } from '@lydell/node-pty';
import type { SpawnPty } from './terminal-manager.ts';

/**
 * Real pseudo-terminals, running the user's login shell (`$SHELL`, else bash) with the server's
 * environment (including the app's env file), as if opened in a terminal window. A chat's terminal
 * view runs the engine's command line instead, with the environment the engine gives it.
 */
export function createPtySpawner(env: NodeJS.ProcessEnv): SpawnPty {
  const shell = env.SHELL || '/bin/bash';
  return ({ cwd, cols, rows, command }) =>
    spawn(command?.file ?? shell, command?.args ?? [], {
      name: 'xterm-256color',
      cwd,
      cols,
      rows,
      env: { ...(command?.env ?? env), TERM: 'xterm-256color' },
    });
}
