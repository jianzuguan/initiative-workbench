import type { ClaudeAccount, ClaudeLogin } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { createFakeEngine } from '../src/engines/fake.ts';
import type { AccountStatus, EngineAccount, LoginControl } from '../src/engines/types.ts';
import { accountRoutes } from '../src/http/account.ts';

function fakeLogin() {
  let state: ClaudeLogin = { state: 'idle' };
  const calls: string[] = [];
  const login: LoginControl = {
    state: () => state,
    start: () => {
      calls.push('start');
      state = { state: 'waiting', url: null };
    },
    sendCode: (code) => {
      calls.push(`code ${code}`);
      return state.state === 'waiting';
    },
    cancel: () => {
      calls.push('cancel');
      state = { state: 'idle' };
    },
    onChange: () => {},
  };
  return { login, calls };
}

const signedOut: AccountStatus = { signedIn: false, method: 'none', email: null, note: null };

function setup(account: EngineAccount) {
  const app = accountRoutes({ account });
  return async <T>(method: string, path: string, body?: unknown): Promise<[number, T]> => {
    const response = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    return [response.status, (await response.json()) as T];
  };
}

describe('account routes', () => {
  it('says whether Claude is signed in and whether the app can sign it in', async () => {
    const { login } = fakeLogin();
    const call = setup({ login, status: async () => signedOut });
    expect(await call<ClaudeAccount>('GET', '/account')).toEqual([
      200,
      { ...signedOut, canSignIn: true, login: { state: 'idle' } },
    ]);
    const fake = setup(createFakeEngine().account);
    expect(await fake<ClaudeAccount>('GET', '/account')).toEqual([
      200,
      { signedIn: true, method: 'fake', email: null, note: null, canSignIn: false, login: { state: 'idle' } },
    ]);
  });

  it('starts, feeds and cancels a sign-in', async () => {
    const { login, calls } = fakeLogin();
    const call = setup({ login, status: async () => signedOut });
    expect(await call('POST', '/account/login')).toEqual([200, { state: 'waiting', url: null }]);
    expect((await call<ClaudeAccount>('GET', '/account'))[1].login).toEqual({ state: 'waiting', url: null });
    expect(await call('POST', '/account/login/code', { code: ' abc#def ' })).toEqual([200, { sent: true }]);
    expect(await call('POST', '/account/login/cancel')).toEqual([200, { state: 'idle' }]);
    expect(await call('POST', '/account/login/code', { code: 'abc' })).toEqual([
      409,
      { error: 'No sign-in is waiting for a code' },
    ]);
    expect(calls).toEqual(['start', 'code abc#def', 'cancel', 'code abc']);
  });

  it('refuses an empty or missing code', async () => {
    const { login, calls } = fakeLogin();
    const call = setup({ login, status: async () => signedOut });
    for (const body of [{ code: '   ' }, {}, 'nope']) {
      expect(await call('POST', '/account/login/code', body)).toEqual([
        400,
        { error: 'Paste the code from the Claude page' },
      ]);
    }
    expect(calls).toEqual([]);
  });

  it('refuses to sign in where the app does not sign in', async () => {
    const call = setup({ login: null, status: async () => signedOut });
    const refused = [409, { error: 'This server does not sign in to Claude from the app' }];
    expect(await call('POST', '/account/login')).toEqual(refused);
    expect(await call('POST', '/account/login/code', { code: 'x' })).toEqual(refused);
    expect(await call('POST', '/account/login/cancel')).toEqual(refused);
  });
});
