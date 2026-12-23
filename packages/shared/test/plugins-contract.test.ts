import { describe, expect, it } from 'vitest';
import {
  PluginId,
  PluginInboxItem,
  PluginList,
  PluginManifest,
  PluginNode,
  PluginPage,
  PluginRequest,
  UpdatePluginRequest,
} from '../src/index.ts';

describe('plugin contract', () => {
  it('takes folder names that are safe in a path and a URL', () => {
    for (const id of ['clock', 'status-board', '2048', 'a', 'a'.repeat(64)]) {
      expect(PluginId.safeParse(id).success, id).toBe(true);
    }
    for (const id of ['', '..', 'a/b', '-a', 'Clock', 'a b', 'a.b', 'a'.repeat(65)]) {
      expect(PluginId.safeParse(id).success, id).toBe(false);
    }
  });

  it('needs a name and a place, trims, and defaults the description', () => {
    expect(PluginManifest.parse({ name: ' Clock ', place: 'side', description: ' x ' })).toEqual({
      name: 'Clock',
      place: 'side',
      description: 'x',
    });
    expect(PluginManifest.parse({ name: 'a'.repeat(60), place: 'main' }).description).toBe('');
    for (const bad of [
      { place: 'main' },
      { name: 'Clock' },
      { name: '  ', place: 'main' },
      { name: 'a'.repeat(61), place: 'main' },
      { name: 'Clock', place: 'top' },
      { name: 'Clock', place: 'main', description: 'a'.repeat(301) },
    ]) {
      expect(PluginManifest.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('keeps every field of what the server lists and what plugins see', () => {
    const plugin = { id: 'clock', name: 'Clock', description: '', place: 'side', enabled: false, problem: null };
    const list = { folder: '/plugins', plugins: [plugin] };
    expect(PluginList.parse(list)).toEqual(list);
    expect(PluginPage.parse({ html: '<p>' })).toEqual({ html: '<p>' });
    expect(UpdatePluginRequest.safeParse({}).success).toBe(false);
    for (const kind of ['node', 'chat', 'terminal']) {
      const node = { id: 'n', parentId: null, kind, title: 't', status: null };
      expect(PluginNode.parse(node)).toEqual(node);
    }
    const item = { id: 'i', nodeId: 'n', type: 'review', summary: 's', createdAt: 't' };
    expect(PluginInboxItem.parse(item)).toEqual(item);
  });

  it('lets a plugin ask for nodes, the inbox, and to open a node, and nothing else', () => {
    expect(PluginRequest.safeParse({ requestId: 1, method: 'nodes' }).success).toBe(true);
    expect(PluginRequest.safeParse({ requestId: 1, method: 'inbox' }).success).toBe(true);
    expect(PluginRequest.safeParse({ requestId: 1, method: 'open', nodeId: 'n' }).success).toBe(true);
    expect(PluginRequest.safeParse({ requestId: 1, method: 'open' }).success).toBe(false);
    expect(PluginRequest.safeParse({ method: 'nodes' }).success).toBe(false);
    expect(PluginRequest.safeParse({ requestId: 1, method: 'send', nodeId: 'n' }).success).toBe(false);
  });
});
