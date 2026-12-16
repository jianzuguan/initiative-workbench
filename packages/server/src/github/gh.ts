import { execFile } from 'node:child_process';
import type { GhRunner } from './pr-poller.ts';

/** Runs the GitHub CLI you're signed in to. Needs `gh` on PATH; failures reject with its stderr. */
export const runGh: GhRunner = (args, cwd) =>
  new Promise((resolve, reject) => {
    execFile('gh', args, { cwd, timeout: 30_000, maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout);
    });
  });
