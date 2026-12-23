import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { listEvents } from '../src/store/events.ts';
import { childNodes, getNode, listNodes } from '../src/store/nodes.ts';
import { getSession, getTerminalMark } from '../src/store/sessions.ts';
import { getWorkItem } from '../src/store/work-items.ts';

const migrations = join(import.meta.dirname, '../src/db/migrations');

const journal = JSON.parse(readFileSync(join(migrations, 'meta/_journal.json'), 'utf8')) as {
  entries: { idx: number; when: number; tag: string }[];
};

/** A database as migration `last` left it, holding what `rows` inserts, marked so that only later ones run on open. */
function databaseAt(last: number, rows: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'iw-mig-')), 'old.db');
  const old = new Database(file);
  old.exec(
    'create table "__drizzle_migrations" (id integer primary key autoincrement, hash text not null, created_at numeric)',
  );
  for (const entry of journal.entries.filter((e) => e.idx <= last)) {
    const sql = readFileSync(join(migrations, `${entry.tag}.sql`), 'utf8');
    for (const statement of sql.split('--> statement-breakpoint')) old.exec(statement);
    old.prepare('insert into "__drizzle_migrations" (hash, created_at) values (?, ?)').run('x', entry.when);
  }
  old.exec(rows);
  old.close();
  return file;
}

describe('organization migration', () => {
  it('keeps sessions created before it, at the top level', () => {
    const file = databaseAt(
      0,
      `insert into sessions (id, engine, title, cwd, status) values ('s1', 'fake', 'old', '/tmp', 'done')`,
    );
    const db = openDb(file);
    expect(getSession(db, 's1')).toMatchObject({ title: 'old', cwd: '/tmp', view: 'chat' });
    expect(listNodes(db)).toMatchObject([{ id: 's1', name: 'old', parentId: null, order: 0 }]);
  });
});

describe('nodes migration', () => {
  it('turns initiatives, directions, groups and features into nodes, keeping where everything sat', () => {
    const file = databaseAt(
      8,
      `
      insert into initiatives (id, slug, name, cwd, "order") values ('i', 'i', 'Init', '/work/i', 0);
      insert into directions (id, initiative_id, name, state) values ('d', 'i', 'Dir', 'chosen');
      insert into groups (id, initiative_id, name) values ('g', 'i', 'Group');
      insert into groups (id, initiative_id, parent_group_id, name) values ('g2', 'i', 'g', 'Inner');
      insert into features (id, initiative_id, direction_id, name, closed_at) values ('f', 'i', 'd', 'Feat', 't');
      insert into repos (id, path, default_branch, label) values ('r', '/repo', 'main', 'repo');
      insert into work_items (id, feature_id, repo_id, branch) values ('w', 'f', 'r', 'b');
      insert into sessions (id, engine, title, cwd, status, initiative_id, direction_id, feature_id, work_item_id)
        values ('s1', 'fake', 'in feature', '/work/i', 'done', 'i', 'd', 'f', 'w');
      insert into sessions (id, engine, title, cwd, status, initiative_id, group_id)
        values ('s2', 'fake', 'in group', '/work/i', 'done', 'i', 'g2');
      insert into sessions (id, engine, title, cwd, status, initiative_id, group_id, parent_session_id, kind)
        values ('s3', 'fake', 'fork', '/work/i', 'done', 'i', 'g2', 's2', 'branch');
      insert into sessions (id, engine, title, cwd, status) values ('s4', 'fake', 'loose', '/tmp', 'idle');
      insert into events (session_id, seq, type, body_json) values ('s1', 1, 'prompt', '{}');
    `,
    );
    const db = openDb(file);
    const parents = Object.fromEntries(listNodes(db).map((n) => [n.id, [n.parentId, n.name, n.cwd, n.archivedAt]]));
    expect(parents).toEqual({
      i: [null, 'Init', '/work/i', null],
      d: ['i', 'Dir', null, null],
      g: ['i', 'Group', null, null],
      g2: ['g', 'Inner', null, null],
      f: ['d', 'Feat', null, null],
      s1: ['f', 'in feature', null, null],
      s2: ['g2', 'in group', null, null],
      s3: ['s2', 'fork', null, null],
      s4: [null, 'loose', null, null],
    });
    expect(getSession(db, 's1')).toMatchObject({ workItemId: 'w' });
    expect(getSession(db, 's3')).toMatchObject({ forkedFromId: 's2', kind: 'branch' });
    expect(getWorkItem(db, 'w')).toMatchObject({ nodeId: 'f', branch: 'b' });
  });
});

describe('every session gets a node', () => {
  const file = () =>
    databaseAt(
      13,
      `
      insert into nodes (id, parent_id, name, "order", cwd, archived_at) values
        ('a', null, 'a', 0, '/a', null), ('b', 'a', 'b', 1, null, null), ('c', 'a', 'c', 0, null, null),
        ('gone', null, 'gone', 1, null, 'then'), ('in-gone', 'gone', 'in-gone', 0, null, null);
      insert into sessions (id, parent_id, title, "order", kind, view, engine, engine_session_id, cwd, status, archived_at,
          terminal_mark, forked_from_seq) values
        ('chat2', 'a', 'second', 1, 'main', 'chat', 'claude-sdk', 'e2', '/a', 'done', null, null, null),
        ('chat1', 'a', 'first', 0, 'main', 'terminal', 'claude-sdk', 'e1', '/a', 'idle', null, 'm1', null),
        ('fork', 'chat1', 'fork', 0, 'branch', 'chat', 'claude-sdk', 'e3', '/a', 'idle', null, null, 7),
        ('aside', 'chat1', 'aside', 1, 'temp', 'chat', 'claude-sdk', 'e4', '/a', 'idle', 'then', null, 3),
        ('shell', 'a', 'shell', 2, 'terminal', 'chat', 'shell', null, '/home', 'idle', null, null, null),
        ('loose', null, 'loose', 0, 'main', 'chat', 'claude-sdk', null, '/u', 'idle', null, null, null),
        ('stranded', 'in-gone', 'stranded', 0, 'main', 'chat', 'claude-sdk', null, '/u', 'idle', null, null, null),
        ('under', 'stranded', 'under', 0, 'branch', 'chat', 'claude-sdk', null, '/u', 'idle', null, null, null),
        ('fork-of-gone', 'aside', 'fog', 0, 'branch', 'chat', 'claude-sdk', null, '/u', 'idle', null, null, null),
        ('no-parent', 'nope', 'np', 0, 'main', 'chat', 'claude-sdk', null, '/u', 'idle', null, null, null);
      insert into events (session_id, seq, type, body_json) values ('chat1', 1, 'final', '{"type":"final"}');
      `,
    );

  it('keeps the tree as it was drawn: nodes first, then chats and terminals, and what was in Unsorted at the end', () => {
    const db = openDb(file());
    const children = (id: string | null) => childNodes(db, id).map((n) => [n.id, n.order]);
    expect(children('a')).toEqual([
      ['c', 0],
      ['b', 1],
      ['chat1', 2],
      ['chat2', 3],
      ['shell', 4],
    ]);
    expect(children('chat1')).toEqual([['fork', 0]]);
    expect(children('stranded')).toEqual([['under', 0]]);
    expect(
      children(null)
        .map(([id]) => id)
        .slice(0, 2),
    ).toEqual(['a', 'loose']);
    expect(
      children(null)
        .map(([id]) => id)
        .sort(),
    ).toEqual(['a', 'fork-of-gone', 'loose', 'no-parent', 'stranded']);
    // What was archived stays archived, in its place.
    expect(getNode(db, 'aside')).toMatchObject({ parentId: 'chat1', archivedAt: 'then' });
    expect(getNode(db, 'in-gone')).toMatchObject({ parentId: 'gone', archivedAt: null });
  });

  it('keeps each chat’s conversation, view and fork, and makes terminals a view', () => {
    const db = openDb(file());
    expect(getSession(db, 'chat1')).toMatchObject({ engineSessionId: 'e1', view: 'terminal', title: 'first' });
    expect(getTerminalMark(db, 'chat1')).toBe('m1');
    expect(getSession(db, 'fork')).toMatchObject({ kind: 'branch', forkedFromId: 'chat1', forkedFromSeq: 7 });
    expect(getSession(db, 'chat2')?.forkedFromId).toBeNull();
    expect(getSession(db, 'shell')).toMatchObject({ kind: 'main', view: 'terminal', hasConversation: false });
    expect(listEvents(db, 'chat1')).toHaveLength(1);
  });

  it('first copies the database beside it, once', () => {
    const path = file();
    openDb(path);
    const copy = `${path}.before-${journal.entries.at(-1)?.tag}`;
    const before = new Database(copy, { readonly: true });
    expect(before.prepare('select count(*) as n from sessions where parent_id is not null').get()).toEqual({ n: 9 });
    before.close();
    const fresh = join(mkdtempSync(join(tmpdir(), 'iw-mig-')), 'new.db');
    openDb(fresh);
    openDb(fresh);
    expect(existsSync(`${fresh}.before-${journal.entries.at(-1)?.tag}`)).toBe(false);
  });
});
