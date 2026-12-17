import type { ClaudeAccount } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { bannerState } from '../src/account/banner-state.ts';

const account = (over: Partial<ClaudeAccount> = {}): ClaudeAccount => ({
  signedIn: false,
  method: 'none',
  email: null,
  canSignIn: true,
  note: null,
  login: { state: 'idle' },
  ...over,
});

describe('bannerState', () => {
  it('shows nothing until the server answers, or once Claude is signed in', () => {
    expect(bannerState(undefined)).toBeNull();
    expect(bannerState(account({ signedIn: true, method: 'claude.ai' }))).toBeNull();
  });

  it('offers to sign in, with why it cannot when it cannot', () => {
    expect(bannerState(account())).toEqual({ state: 'signed-out', note: null });
    expect(bannerState(account({ canSignIn: false, note: 'Set ANTHROPIC_API_KEY' }))).toEqual({
      state: 'signed-out',
      note: 'Set ANTHROPIC_API_KEY',
    });
  });

  it('follows a sign-in in progress, even when signing in again', () => {
    expect(bannerState(account({ login: { state: 'waiting', url: null } }))).toEqual({ state: 'waiting', url: null });
    const url = 'https://claude.ai/oauth/authorize?z-x';
    expect(bannerState(account({ signedIn: true, login: { state: 'waiting', url } }))).toEqual({
      state: 'waiting',
      url,
    });
  });

  it('says why a sign-in failed, until Claude is signed in some other way', () => {
    const failed = { state: 'failed', error: "Couldn't log in" } as const;
    expect(bannerState(account({ login: failed }))).toEqual(failed);
    expect(bannerState(account({ signedIn: true, login: failed }))).toBeNull();
  });

  it('shows a request that failed in the app, whatever the server last said', () => {
    expect(bannerState(undefined, 'POST /account/login failed: 409')).toEqual({
      state: 'failed',
      error: 'POST /account/login failed: 409',
    });
    expect(bannerState(account({ signedIn: true }), 'oops')).toEqual({ state: 'failed', error: 'oops' });
  });
});
