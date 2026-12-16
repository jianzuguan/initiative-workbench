import type { Idea } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { ideas } from '../src/db/schema.ts';
import { ideasRoutes } from '../src/http/ideas.ts';

function setup() {
  const db = openDb(':memory:');
  let changes = 0;
  let clock = Date.parse('2026-12-16T10:00:00.000Z');
  const app = ideasRoutes({
    db,
    onIdeasChanged: () => {
      changes += 1;
    },
    now: () => new Date(clock),
  });
  const call = async <T>(method: string, path: string, body?: unknown): Promise<[number, T]> => {
    const response = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    return [response.status, (await response.json()) as T];
  };
  const tick = () => {
    clock += 60_000;
  };
  return { db, call, tick, changes: () => changes };
}

describe('ideas', () => {
  it('captures a typed idea, trimmed, as new, and tells clients', async () => {
    const s = setup();
    const [status, idea] = await s.call<Idea>('POST', '/ideas', { text: '  Try a dark theme  ' });
    expect(status).toBe(201);
    expect(idea).toMatchObject({
      text: 'Try a dark theme',
      rawTranscript: null,
      source: 'typed',
      state: 'new',
      pickedUpBySessionId: null,
      reviewedAt: null,
    });
    expect(idea.id).toEqual(expect.any(String));
    expect(s.changes()).toBe(1);
  });

  it('keeps what was heard beside a spoken idea', async () => {
    const s = setup();
    const [, idea] = await s.call<Idea>('POST', '/ideas', {
      text: 'Add voice notes.',
      rawTranscript: 'um add voice notes',
      source: 'voice',
    });
    expect(idea).toMatchObject({ text: 'Add voice notes.', rawTranscript: 'um add voice notes', source: 'voice' });
  });

  it('lists ideas newest first', async () => {
    const s = setup();
    s.db.insert(ideas).values({ id: 'a', text: 'old', source: 'typed', createdAt: '1' }).run();
    s.db.insert(ideas).values({ id: 'b', text: 'new', source: 'typed', createdAt: '2' }).run();
    s.db.insert(ideas).values({ id: 'c', text: 'same time, later id', source: 'typed', createdAt: '2' }).run();
    const [status, list] = await s.call<Idea[]>('GET', '/ideas');
    expect(status).toBe(200);
    expect(list.map((i) => i.text)).toEqual(['same time, later id', 'new', 'old']);
  });

  it('refuses an empty or oversized idea, and a body that is not JSON', async () => {
    const s = setup();
    expect((await s.call('POST', '/ideas', { text: '   ' }))[0]).toBe(400);
    expect((await s.call('POST', '/ideas', { text: 'x'.repeat(10_001) }))[0]).toBe(400);
    expect((await s.call('POST', '/ideas', { text: 'x'.repeat(10_000) }))[0]).toBe(201);
    expect((await s.call('POST', '/ideas', { text: 'x', source: 'fax' }))[0]).toBe(400);
    const [status, body] = await s.call<{ error: string }>('POST', '/ideas', '{');
    expect(status).toBe(400);
    expect(body.error).toEqual(expect.any(String));
    expect(s.changes()).toBe(1);
  });

  it('reviews an idea: picked up or discarded records when, back to new clears it', async () => {
    const s = setup();
    const [, idea] = await s.call<Idea>('POST', '/ideas', { text: 'x' });
    s.tick();
    const [, picked] = await s.call<Idea>('PATCH', `/ideas/${idea.id}`, { state: 'picked_up' });
    expect(picked).toMatchObject({ state: 'picked_up', reviewedAt: '2026-12-16T10:01:00.000Z' });
    s.tick();
    const [, dropped] = await s.call<Idea>('PATCH', `/ideas/${idea.id}`, { state: 'discarded' });
    expect(dropped).toMatchObject({ state: 'discarded', reviewedAt: '2026-12-16T10:02:00.000Z' });
    const [, back] = await s.call<Idea>('PATCH', `/ideas/${idea.id}`, { state: 'new' });
    expect(back).toMatchObject({ state: 'new', reviewedAt: null });
    expect(s.changes()).toBe(4);
  });

  it('edits the text without touching the review', async () => {
    const s = setup();
    const [, idea] = await s.call<Idea>('POST', '/ideas', { text: 'x' });
    await s.call('PATCH', `/ideas/${idea.id}`, { state: 'picked_up' });
    s.tick();
    const [status, edited] = await s.call<Idea>('PATCH', `/ideas/${idea.id}`, { text: ' better ' });
    expect(status).toBe(200);
    expect(edited).toMatchObject({ text: 'better', state: 'picked_up', reviewedAt: '2026-12-16T10:00:00.000Z' });
  });

  it('treats an empty change as a no-op that returns the idea, and still 404s an unknown one', async () => {
    const s = setup();
    const [, idea] = await s.call<Idea>('POST', '/ideas', { text: 'x' });
    expect(await s.call('PATCH', `/ideas/${idea.id}`, {})).toEqual([200, idea]);
    expect(await s.call('PATCH', '/ideas/nope', {})).toEqual([404, { error: 'Not found' }]);
  });

  it('404s an unknown idea and 400s a bad change, without telling clients', async () => {
    const s = setup();
    expect(await s.call('PATCH', '/ideas/nope', { state: 'discarded' })).toEqual([404, { error: 'Not found' }]);
    const [, idea] = await s.call<Idea>('POST', '/ideas', { text: 'x' });
    expect((await s.call('PATCH', `/ideas/${idea.id}`, { state: 'maybe' }))[0]).toBe(400);
    expect((await s.call('PATCH', `/ideas/${idea.id}`, '{'))[0]).toBe(400);
    expect(s.changes()).toBe(1);
  });

  it('uses the real clock by default', async () => {
    const db = openDb(':memory:');
    const app = ideasRoutes({ db, onIdeasChanged: () => {} });
    const post = await app.request('/ideas', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"text":"x"}',
    });
    const { id } = (await post.json()) as Idea;
    const patch = await app.request(`/ideas/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: '{"state":"discarded"}',
    });
    const { reviewedAt } = (await patch.json()) as Idea;
    expect(Math.abs(Date.parse(reviewedAt ?? '') - Date.now())).toBeLessThan(5_000);
  });
});
