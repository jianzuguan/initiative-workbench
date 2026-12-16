import { describe, expect, it } from 'vitest';
import {
  authHeaders,
  forgetToken,
  SignInNeeded,
  savedToken,
  saveToken,
  socketProtocols,
  tokenProblem,
} from '../src/api/token.ts';
import { memoryStorage } from './memory-storage.ts';

describe('server token in the browser', () => {
  it('is saved, read back and forgotten', () => {
    const store = memoryStorage();
    expect(savedToken(store)).toBeUndefined();
    expect(saveToken('abc', store)).toBe(true);
    expect(savedToken(store)).toBe('abc');
    expect(store.getItem('iw.serverToken')).toBe('abc');
    forgetToken(store);
    expect(savedToken(store)).toBeUndefined();
  });

  it('acts as if there is none where the browser blocks site data', () => {
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(savedToken(blocked)).toBeUndefined();
    expect(saveToken('abc', blocked)).toBe(false);
    expect(() => forgetToken(blocked)).not.toThrow();
    // No localStorage at all (as here in Node) is the same.
    expect(savedToken()).toBeUndefined();
    expect(saveToken('abc')).toBe(false);
    expect(() => forgetToken()).not.toThrow();
  });

  it('goes in a bearer header, only when there is one', () => {
    expect(authHeaders('abc')).toEqual({ authorization: 'Bearer abc' });
    expect(authHeaders(undefined)).toEqual({});
    expect(authHeaders('')).toEqual({});
  });

  it('rides in a WebSocket subprotocol next to the one the server answers', () => {
    expect(socketProtocols('abc')).toEqual(['iw', 'iw-token.abc']);
    expect(socketProtocols(undefined)).toEqual([]);
    expect(socketProtocols('')).toEqual([]);
  });

  it('says why pasted text is not a token', () => {
    expect(tokenProblem('')).toBe('Paste the token first');
    expect(tokenProblem('   ')).toBe('Paste the token first');
    const rule = 'A server token is at least 32 letters, digits, "-" or "_"';
    expect(tokenProblem('a'.repeat(31))).toBe(rule);
    expect(tokenProblem(`${'a'.repeat(32)} b`)).toBe(rule);
    expect(tokenProblem(`${'a'.repeat(32)}=`)).toBe(rule);
    expect(tokenProblem(`=${'a'.repeat(32)}`)).toBe(rule);
    expect(tokenProblem('aB3_-'.repeat(7))).toBeUndefined();
    expect(tokenProblem(`  ${'a'.repeat(32)}\n`)).toBeUndefined();
  });

  it('has a refusal error with a plain message', () => {
    expect(new SignInNeeded()).toBeInstanceOf(Error);
    expect(new SignInNeeded().message).toBe('Sign in with the server token');
  });
});
