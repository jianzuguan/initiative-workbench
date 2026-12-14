import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { listInitiatives } from '../src/store/initiatives.ts';
import { getSession } from '../src/store/sessions.ts';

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
    expect(getSession(db, 's1')).toMatchObject({ title: 'old', initiativeId: null, groupId: null, order: 0 });
    expect(listInitiatives(db)).toEqual([]);
  });
});
