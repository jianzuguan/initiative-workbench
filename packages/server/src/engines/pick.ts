import type { Config } from '../config.ts';
import { createClaudeSdkEngine } from './claude-sdk/adapter.ts';
import { createFakeEngine } from './fake.ts';
import type { EngineAdapter } from './types.ts';

/** The engine named in config.json. Call after checkAuth has passed. */
export function pickEngine(config: Config, env: NodeJS.ProcessEnv): EngineAdapter {
  switch (config.engine) {
    case 'fake':
      return createFakeEngine({ delayMs: 300 });
    case 'claude-sdk':
      return createClaudeSdkEngine({ env, authMode: config.authMode });
  }
}
