import { homedir } from 'node:os';
import { join } from 'node:path';

export type Paths = {
  config: string;
  data: string;
  state: string;
  cache: string;
  database: string;
  initiatives: string;
  /** Worktrees the app creates (and so may delete). */
  worktrees: string;
  /** Plugins: one folder each, put there by you. */
  plugins: string;
  /** whisper.cpp models. */
  whisper: string;
  /** Recordings waiting to be transcribed (deleted straight after). */
  voiceTmp: string;
  /** Shell startup files that let terminals report the Claude Code session running in them. */
  shell: string;
  /** Where Claude Code in a terminal reports its session id, one file per node. */
  claudeSessions: string;
  /** Conversations typed into the fake engine's command line (fake engine only). */
  fakeTranscripts: string;
};

const APP = 'initiative-workbench';

/** Every on-disk location the app uses, per the XDG Base Directory spec. Pure: no filesystem access. */
export function resolvePaths(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): Paths {
  const base = (name: string, fallback: string) => join(env[name] || join(home, fallback), APP);
  const data = base('XDG_DATA_HOME', '.local/share');
  return {
    config: base('XDG_CONFIG_HOME', '.config'),
    data,
    state: base('XDG_STATE_HOME', '.local/state'),
    cache: base('XDG_CACHE_HOME', '.cache'),
    database: join(data, 'workbench.db'),
    initiatives: join(data, 'initiatives'),
    worktrees: join(data, 'worktrees'),
    plugins: join(data, 'plugins'),
    whisper: join(data, 'whisper'),
    voiceTmp: join(base('XDG_CACHE_HOME', '.cache'), 'voice'),
    shell: join(base('XDG_STATE_HOME', '.local/state'), 'shell'),
    claudeSessions: join(base('XDG_STATE_HOME', '.local/state'), 'claude-sessions'),
    fakeTranscripts: join(base('XDG_STATE_HOME', '.local/state'), 'fake-transcripts'),
  };
}
