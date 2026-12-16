import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../src/app.ts';
import { Config } from '../src/config.ts';
import { openDb } from '../src/db/open.ts';
import { createFakeEngine } from '../src/engines/fake.ts';
import { resolvePaths } from '../src/paths.ts';

const TOKEN = 'k'.repeat(40);
let stop: (() => Promise<void>) | undefined;

afterEach(async () => {
  await stop?.();
  stop = undefined;
});

async function start(token?: string) {
  const app = createApp({
    config: Config.parse({ engine: 'fake', prPollMinutes: 0 }),
    paths: resolvePaths({}, mkdtempSync(join(tmpdir(), 'iw-token-'))),
    db: openDb(':memory:'),
    engine: createFakeEngine(),
    spawnPty: () => {
      throw new Error('no shells in this test');
    },
    gh: async () => '',
    token,
  });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  stop = app.close;
  return `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
}

const health = (host: string, headers: Record<string, string> = {}) =>
  fetch(`http://${host}/api/health`, { headers }).then(async (r) => ({ status: r.status, body: await r.json() }));

/** Resolves with the subprotocol the server picked, or rejects with the HTTP status it refused with. */
function openSocket(host: string, protocols?: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${host}/ws`, protocols);
    ws.on('open', () => {
      resolve(ws.protocol);
      ws.close();
    });
    ws.on('unexpected-response', (_request, response) => reject(new Error(String(response.statusCode))));
    ws.on('error', reject);
  });
}

describe('server token', () => {
  it('is not needed when none is configured', async () => {
    const host = await start();
    expect((await health(host)).status).toBe(200);
    await expect(openSocket(host)).resolves.toBe('');
  });

  it('is needed on every API request when configured', async () => {
    const host = await start(TOKEN);
    expect(await health(host)).toEqual({ status: 401, body: { error: 'Sign in with the server token' } });
    expect((await health(host, { authorization: `Bearer ${'x'.repeat(40)}` })).status).toBe(401);
    expect((await health(host, { authorization: `Bearer ${TOKEN}` })).status).toBe(200);
  });

  it('checks the forged-request rules before the token', async () => {
    const host = await start(TOKEN);
    const forged = await health(host, { authorization: `Bearer ${TOKEN}`, origin: 'https://evil.com' });
    expect(forged).toEqual({ status: 403, body: { error: 'Cross-site request refused' } });
  });

  it('is needed to open the WebSocket, and is never echoed back', async () => {
    const host = await start(TOKEN);
    await expect(openSocket(host)).rejects.toThrow('401');
    await expect(openSocket(host, ['iw', `iw-token.${'x'.repeat(40)}`])).rejects.toThrow('401');
    await expect(openSocket(host, ['iw', `iw-token.${TOKEN}`])).resolves.toBe('iw');
  });

  it('refuses a WebSocket from another site even with the token', async () => {
    const host = await start(TOKEN);
    const ws = new WebSocket(`ws://${host}/ws`, ['iw', `iw-token.${TOKEN}`], { origin: 'https://evil.com' });
    const status = await new Promise((resolve) => ws.on('unexpected-response', (_q, r) => resolve(r.statusCode)));
    expect(status).toBe(403);
  });
});
