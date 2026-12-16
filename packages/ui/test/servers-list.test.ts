import { describe, expect, it } from 'vitest';
import { addServer, loadServers, removeServer, saveServers, serverOrigin } from '../src/servers/list.ts';
import { memoryStorage } from './memory-storage.ts';

const here = 'http://127.0.0.1:4317';

describe('server switcher list', () => {
  it('reads a typed address as an origin', () => {
    expect(serverOrigin('laptop:4317')).toEqual({ origin: 'http://laptop:4317' });
    expect(serverOrigin('  https://Box.example/some/page?x=1 ')).toEqual({ origin: 'https://box.example' });
    expect(serverOrigin('HTTP://box:80')).toEqual({ origin: 'http://box' });
    expect(serverOrigin('box:4317/?next=http://elsewhere')).toEqual({ origin: 'http://box:4317' });
    expect(serverOrigin('')).toEqual({ problem: 'Type the server address' });
    expect(serverOrigin('  ')).toEqual({ problem: 'Type the server address' });
    expect(serverOrigin('http://')).toEqual({ problem: 'That is not an address' });
    expect(serverOrigin('ftp://box')).toEqual({ problem: 'Use an http:// or https:// address' });
    expect(serverOrigin('javascript:alert(1)')).toEqual({ problem: 'That is not an address' });
  });

  it('adds, renames by address, and removes', () => {
    const one = addServer([], ' Laptop ', 'laptop:4317', here);
    expect(one).toEqual({ servers: [{ name: 'Laptop', url: 'http://laptop:4317' }] });
    if (!('servers' in one)) throw new Error('expected a list');
    const renamed = addServer(one.servers, 'Work laptop', 'http://laptop:4317/', here);
    expect(renamed).toEqual({ servers: [{ name: 'Work laptop', url: 'http://laptop:4317' }] });
    const unnamed = addServer(one.servers, '  ', 'desk:4317', here);
    expect(unnamed).toEqual({
      servers: [
        { name: 'Laptop', url: 'http://laptop:4317' },
        { name: 'desk:4317', url: 'http://desk:4317' },
      ],
    });
    if (!('servers' in unnamed)) throw new Error('expected a list');
    expect(removeServer(unnamed.servers, 'http://laptop:4317')).toEqual([
      { name: 'desk:4317', url: 'http://desk:4317' },
    ]);
  });

  it('refuses this server and bad addresses', () => {
    expect(addServer([], 'Me', '127.0.0.1:4317', here)).toEqual({ problem: 'That is this server' });
    expect(addServer([], 'X', '', here)).toEqual({ problem: 'Type the server address' });
  });

  it('is saved in this browser, and anything unreadable counts as empty', () => {
    const store = memoryStorage();
    expect(loadServers(store)).toEqual([]);
    expect(saveServers([{ name: 'Laptop', url: 'http://laptop:4317' }], store)).toBe(true);
    expect(loadServers(store)).toEqual([{ name: 'Laptop', url: 'http://laptop:4317' }]);
    store.setItem('iw.servers', '{not json');
    expect(loadServers(store)).toEqual([]);
    store.setItem('iw.servers', '{"name":"x"}');
    expect(loadServers(store)).toEqual([]);
    store.setItem(
      'iw.servers',
      JSON.stringify([{ name: 'ok', url: 'http://a' }, { name: 1, url: 'http://b' }, null, { name: 'c' }]),
    );
    expect(loadServers(store)).toEqual([{ name: 'ok', url: 'http://a' }]);
    // No localStorage (as here in Node), or a browser that blocks it.
    expect(loadServers()).toEqual([]);
    expect(saveServers([])).toBe(false);
  });
});
