import { describe, expect, it } from 'vitest';
import { presentedToken, refuseRequest, tokenMatches } from '../src/http/guard.ts';

const ok = { method: 'POST', host: '127.0.0.1:4317', origin: undefined, contentType: 'application/json' };

describe('refuseRequest', () => {
  it('lets the app, the dev server and local tools through', () => {
    expect(refuseRequest(ok)).toBeUndefined();
    expect(refuseRequest({ ...ok, origin: 'http://127.0.0.1:4317' })).toBeUndefined();
    expect(refuseRequest({ ...ok, host: 'localhost:5173', origin: 'http://localhost:5173' })).toBeUndefined();
    expect(refuseRequest({ ...ok, host: '[::1]:4317', origin: 'http://[::1]:4317' })).toBeUndefined();
    expect(refuseRequest({ ...ok, contentType: 'Application/JSON; charset=utf-8' })).toBeUndefined();
    expect(refuseRequest({ ...ok, method: 'GET', contentType: undefined })).toBeUndefined();
    expect(refuseRequest({ ...ok, method: 'HEAD', contentType: undefined })).toBeUndefined();
  });

  it('refuses a host name that is not this machine (DNS rebinding)', () => {
    for (const host of ['evil.com:4317', '127.0.0.1.evil.com', undefined, '', 'bad host']) {
      expect(refuseRequest({ ...ok, host })).toBe('Host must be this machine');
    }
  });

  it('refuses requests from other sites', () => {
    for (const origin of ['https://evil.com', 'null', 'http://127.0.0.2:4317', '']) {
      expect(refuseRequest({ ...ok, origin })).toBe('Cross-site request refused');
    }
  });

  it('refuses changes that are not JSON, which a page could send without asking', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      for (const contentType of [undefined, 'text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) {
        expect(refuseRequest({ ...ok, method, contentType })).toBe('Changes must be sent as application/json');
      }
    }
  });
});

describe('refuseRequest with a server token (remote)', () => {
  const remote = { ...ok, host: 'laptop.tail1234.ts.net:4317' };

  it('lets other machines in by any host name', () => {
    expect(refuseRequest(remote, true)).toBeUndefined();
    expect(refuseRequest({ ...remote, host: '100.64.0.7:4317' }, true)).toBeUndefined();
    expect(refuseRequest(ok, true)).toBeUndefined();
    expect(refuseRequest(remote)).toBe('Host must be this machine');
  });

  it('still needs a Host header', () => {
    for (const host of [undefined, '', 'bad host']) {
      expect(refuseRequest({ ...ok, host }, true)).toBe('Host must be this machine');
    }
  });

  it('accepts a page only from the server it is talking to', () => {
    expect(refuseRequest({ ...remote, origin: 'http://laptop.tail1234.ts.net:4317' }, true)).toBeUndefined();
    expect(refuseRequest({ ...remote, origin: 'http://LAPTOP.tail1234.ts.net:4317' }, true)).toBeUndefined();
    expect(refuseRequest({ ...ok, host: 'localhost:4317', origin: 'http://localhost:5173' }, true)).toBeUndefined();
    for (const origin of [
      'https://evil.com',
      'http://laptop.tail1234.ts.net:5173',
      'http://127.0.0.1:4317',
      'null',
      '',
    ]) {
      expect(refuseRequest({ ...remote, origin }, true)).toBe('Cross-site request refused');
    }
    // A loopback page can't reach a server named by another host, even with the token rule.
    expect(refuseRequest({ ...remote, origin: 'http://localhost:5173' }, false)).toBe('Host must be this machine');
  });

  it('keeps the JSON rule for changes', () => {
    expect(refuseRequest({ ...remote, contentType: 'text/plain' }, true)).toBe(
      'Changes must be sent as application/json',
    );
  });
});

describe('presentedToken', () => {
  it('reads a bearer header', () => {
    expect(presentedToken('Bearer abc', undefined)).toBe('abc');
    expect(presentedToken('  bearer   abc  ', undefined)).toBe('abc');
    expect(presentedToken('Basic abc', undefined)).toBeUndefined();
    expect(presentedToken('Bearer', undefined)).toBeUndefined();
    expect(presentedToken('Bearer a b', undefined)).toBeUndefined();
    expect(presentedToken('xBearer abc', undefined)).toBeUndefined();
    expect(presentedToken(undefined, undefined)).toBeUndefined();
  });

  it('reads the WebSocket subprotocol a browser offers', () => {
    expect(presentedToken(undefined, 'iw, iw-token.abc')).toBe('abc');
    expect(presentedToken(undefined, 'iw-token.abc,iw')).toBe('abc');
    expect(presentedToken(undefined, 'iw')).toBeUndefined();
    expect(presentedToken(undefined, 'x-iw-token.abc')).toBeUndefined();
    expect(presentedToken('Bearer one', 'iw, iw-token.two')).toBe('one');
  });
});

describe('tokenMatches', () => {
  it('matches only the exact token', () => {
    expect(tokenMatches('a'.repeat(32), 'a'.repeat(32))).toBe(true);
    expect(tokenMatches('a'.repeat(32), 'a'.repeat(31))).toBe(false);
    expect(tokenMatches('a'.repeat(32), `${'a'.repeat(31)}b`)).toBe(false);
    expect(tokenMatches('a'.repeat(32), '')).toBe(false);
    expect(tokenMatches('a'.repeat(32), undefined)).toBe(false);
  });
});
