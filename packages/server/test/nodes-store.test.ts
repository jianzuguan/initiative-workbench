import { beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { folderUnder, slugify } from '../src/store/folders.ts';
import {
  ancestry,
  archiveOnly,
  archiveSubtree,
  childNodes,
  createNode,
  getNode,
  isArchived,
  isWithin,
  restoreSubtree,
  subtree,
  updateNode,
} from '../src/store/nodes.ts';
import { createSession } from '../src/store/sessions.ts';

// a ─ b ─ d
//   └ c
let db: ReturnType<typeof openDb>;
const node = (id: string, parentId: string | null = null) => createNode(db, { id, name: id, parentId });
const children = (id: string | null) => childNodes(db, id).map((n) => n.id);
const archivedAt = (...ids: string[]) => ids.map((id) => getNode(db, id)?.archivedAt);

beforeEach(() => {
  db = openDb(':memory:');
  node('a');
  node('b', 'a');
  node('c', 'a');
  node('d', 'b');
});

describe('walking the tree', () => {
  it('lists what is above and below a node', () => {
    expect(ancestry(db, 'd').map((n) => n.id)).toEqual(['d', 'b', 'a']);
    expect(ancestry(db, null)).toEqual([]);
    expect(ancestry(db, 'nope')).toEqual([]);
    expect(subtree(db, 'a').map((n) => n.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(subtree(db, 'nope')).toEqual([]);
    expect([isWithin(db, 'd', 'a'), isWithin(db, 'a', 'a'), isWithin(db, 'a', 'd')]).toEqual([true, true, false]);
  });

  it('does not hang on a loop', () => {
    updateNode(db, 'a', { parentId: 'd' });
    expect(ancestry(db, 'a').map((n) => n.id)).toEqual(['a', 'd', 'b']);
  });
});

describe('archiving', () => {
  it('takes everything below along, and restores just that', () => {
    expect(archiveSubtree(db, 'd', 'first')).toEqual(['d']);
    expect(archiveSubtree(db, 'a', 'second')).toEqual(['a', 'b', 'c']);
    expect(archivedAt('a', 'b', 'c', 'd')).toEqual(['second', 'second', 'second', 'first']);
    expect(isArchived(db, 'b')).toBe(true);
    expect(restoreSubtree(db, 'a')).toEqual(['a', 'b', 'c']);
    expect(archivedAt('a', 'b', 'c', 'd')).toEqual([null, null, null, 'first']);
    expect(restoreSubtree(db, 'a')).toEqual([]);
    expect(restoreSubtree(db, 'nope')).toEqual([]);
    expect(archiveSubtree(db, 'nope', 't')).toEqual([]);
  });

  it('puts a restored node last, since its slot may be taken', () => {
    archiveSubtree(db, 'b', 't');
    expect(children('a')).toEqual(['c']);
    node('e', 'a');
    restoreSubtree(db, 'b');
    expect(children('a')).toEqual(['c', 'e', 'b']);
  });

  it('can archive some nodes only, moving what stays up to the nearest place left', () => {
    node('e', 'd');
    archiveOnly(db, ['b', 'd'], 't');
    expect(archivedAt('a', 'b', 'c', 'd', 'e')).toEqual([null, 't', null, 't', null]);
    expect(children('a')).toEqual(['c', 'e']);
    // What leaves together keeps its shape.
    expect(getNode(db, 'd')?.parentId).toBe('b');
    archiveOnly(db, ['a'], 't');
    expect(children(null)).toEqual(['c', 'e']);
  });
});

describe('folderUnder', () => {
  it('takes the nearest folder of a node or chat, and a terminal’s only when nothing else has one', () => {
    expect(folderUnder(db, 'd')).toBeUndefined();
    createSession(db, { id: 't', engine: 'shell', title: 't', cwd: '/home', parentId: 'd', view: 'terminal' });
    expect(folderUnder(db, 't')).toBe('/home');
    createSession(db, { id: 'chat', engine: 'x', title: 'chat', cwd: '/chat', parentId: 't' });
    expect(folderUnder(db, 'chat')).toBe('/chat');
    updateNode(db, 'a', { cwd: '/a' });
    expect(folderUnder(db, 't')).toBe('/a');
    updateNode(db, 'chat', { cwd: '/own' });
    expect(folderUnder(db, 'chat')).toBe('/own');
  });
});

describe('slugify', () => {
  it('turns a name into a short kebab-case slug', () => {
    expect(slugify('My Big Idea!')).toBe('my-big-idea');
    expect(slugify('--a  b--')).toBe('a-b');
    expect(slugify('Café')).toBe('cafe');
    expect(slugify('!!!')).toBe('node');
    expect(slugify(`${'a'.repeat(59)} b`)).toBe('a'.repeat(59));
  });
});
