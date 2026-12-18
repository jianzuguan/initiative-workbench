import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { listNodes } from '../src/store/nodes.ts';
import { getSession } from '../src/store/sessions.ts';
import { getWorkItem } from '../src/store/work-items.ts';

const migrations = join(import.meta.dirname, '../src/db/migrations');

describe('organization migration', () => {
  it('keeps sessions created before it as Unsorted, with no initiative created', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'iw-mig-')), 'old.db');
    const old = new Database(file);
    for (const statement of readFileSync(join(migrations, '0000_init.sql'), 'utf8').split('--> statement-breakpoint')) {
      old.exec(statement);
    }
    old.exec(`insert into sessions (id, engine, title, cwd, status) values ('s1', 'fake', 'old', '/tmp', 'done')`);
    // Record 0000 as applied, the way drizzle's migrator does, so only 0001 runs on open.
    const journal = JSON.parse(readFileSync(join(migrations, 'meta/_journal.json'), 'utf8'));
    old.exec(
      'create table "__drizzle_migrations" (id integer primary key autoincrement, hash text not null, created_at numeric)',
    );
    old
      .prepare('insert into "__drizzle_migrations" (hash, created_at) values (?, ?)')
      .run('x', journal.entries[0].when);
    old.close();

    const db = openDb(file);
    expect(getSession(db, 's1')).toMatchObject({ title: 'old', parentId: null, order: 0 });
    expect(listNodes(db)).toEqual([]);
  });
});

describe('nodes migration', () => {
  it('turns initiatives, directions, groups and features into nodes, keeping where everything sat', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'iw-mig-')), 'old.db');
    const old = new Database(file);
    old.pragma('foreign_keys = ON');
    const journal = JSON.parse(readFileSync(join(migrations, 'meta/_journal.json'), 'utf8'));
    const before = journal.entries.filter((e: { idx: number }) => e.idx <= 8);
    for (const entry of before) {
      const sql = readFileSync(join(migrations, `${entry.tag}.sql`), 'utf8');
      for (const statement of sql.split('--> statement-breakpoint')) old.exec(statement);
    }
    old.exec(`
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
    `);
    old.exec(
      'create table "__drizzle_migrations" (id integer primary key autoincrement, hash text not null, created_at numeric)',
    );
    for (const entry of before) {
      old.prepare('insert into "__drizzle_migrations" (hash, created_at) values (?, ?)').run('x', entry.when);
    }
    old.close();

    const db = openDb(file);
    const parents = Object.fromEntries(listNodes(db).map((n) => [n.id, [n.parentId, n.name, n.cwd, n.archivedAt]]));
    expect(parents).toEqual({
      i: [null, 'Init', '/work/i', null],
      d: ['i', 'Dir', null, null],
      g: ['i', 'Group', null, null],
      g2: ['g', 'Inner', null, null],
      f: ['d', 'Feat', null, null],
    });
    expect(getSession(db, 's1')).toMatchObject({ parentId: 'f', workItemId: 'w' });
    expect(getSession(db, 's2')).toMatchObject({ parentId: 'g2' });
    expect(getSession(db, 's3')).toMatchObject({ parentId: 's2', kind: 'branch' });
    expect(getSession(db, 's4')).toMatchObject({ parentId: null });
    expect(getWorkItem(db, 'w')).toMatchObject({ nodeId: 'f', branch: 'b' });
  });
});
