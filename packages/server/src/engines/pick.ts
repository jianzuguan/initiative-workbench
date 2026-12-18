import type { Config } from '../config.ts';
import type { Paths } from '../paths.ts';
import { createClaudeSdkEngine } from './claude-sdk/adapter.ts';
import { createFakeEngine } from './fake.ts';
import type { EngineAdapter } from './types.ts';

/** The engine named in config.json. Call after checkAuth has passed. */
export function pickEngine(config: Config, env: NodeJS.ProcessEnv, paths: Paths): EngineAdapter {
  switch (config.engine) {
    case 'fake':
      return createFakeEngine({ delayMs: 300, transcripts: paths.fakeTranscripts });
    case 'claude-sdk':
      return createClaudeSdkEngine({ env, authMode: config.authMode });
  }
}
