import { mkdtempSync } from 'node:fs';
import { type AddressInfo, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { Config } from '../src/config.ts';
import { openDb } from '../src/db/open.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import { resolvePaths } from '../src/paths.ts';

it('closes even while a browser holds a connection with a request half sent', async () => {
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
  await new Promise<void>((resolve) => socket.once('connect', resolve));
  socket.write('GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\n');
  await new Promise((resolve) => setTimeout(resolve, 50));

  const closed = app.close().then(() => 'closed');
  const timeout = new Promise((resolve) => setTimeout(() => resolve('still open'), 2000));
  expect(await Promise.race([closed, timeout])).toBe('closed');
  socket.destroy();
});
