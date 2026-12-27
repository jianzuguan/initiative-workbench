import { spawn } from '@lydell/node-pty';
import type { ShellIntegration } from './shell-integration.ts';
import type { SpawnPty } from './terminal-manager.ts';

/**
 * Real pseudo-terminals, running the user's shell with the server's environment (including the app's env file), as if
 * opened in a terminal window.
 */
export function createPtySpawner(env: NodeJS.ProcessEnv, integration?: ShellIntegration): SpawnPty {
  const shell = integration?.shell ?? userShell(env);
  return ({ nodeId, cwd, cols, rows }) =>
    spawn(shell, integration?.args ?? [], {
      name: 'xterm-256color',
      cwd,
      cols,
      rows,
      env: { ...env, ...integration?.env(nodeId), TERM: 'xterm-256color' },
    });
}

export const userShell = (env: NodeJS.ProcessEnv) => env.SHELL || '/bin/bash';
