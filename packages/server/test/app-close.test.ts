import { mkdtempSync } from 'node:fs';
import { type AddressInfo, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { Config } from '../src/config.ts';
import { openDb } from '../src/db/open.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import { resolvePaths } from '../src/paths.ts';

describe('closing the app', () => {
  // Browsers open spare connections ahead of time and may send nothing on them. Node's server.close()
  // waits for those until its request timeout (minutes), so stopping the server hung.
  it('does not wait for a connection that has sent nothing', async () => {
    const app = createApp({
      config: Config.parse({ engine: 'fake', prPollMinutes: 0 }),
      paths: resolvePaths({}, mkdtempSync(join(tmpdir(), 'iw-close-'))),
      db: openDb(':memory:'),
      engine: createFakeEngine(),
      spawnPty: () => {
        throw new Error('no shells in this test');
      },
      gh: async () => '',
    });
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const { port } = app.server.address() as AddressInfo;
    const socket = connect(port, '127.0.0.1');
    await new Promise((resolve) => socket.once('connect', resolve));
    const ended = new Promise((resolve) => socket.once('close', resolve));

    const began = Date.now();
    await app.close();
    expect(Date.now() - began).toBeLessThan(2000);
    await ended;
  }, 10_000);
});
