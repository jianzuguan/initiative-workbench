import { describe, expect, it } from 'vitest';
import { refuseRequest } from '../src/http/guard.ts';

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
