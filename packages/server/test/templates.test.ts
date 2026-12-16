import type { PromptTemplate } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { promptTemplates } from '../src/db/schema.ts';
import { templateRoutes } from '../src/http/templates.ts';

function setup() {
  const db = openDb(':memory:');
  const app = templateRoutes({ db });
  const call = async <T>(method: string, path: string, body?: unknown): Promise<[number, T]> => {
    const response = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    return [response.status, (await response.json()) as T];
  };
  return { db, call };
}

const labels = (list: PromptTemplate[]) => list.map((t) => t.label);

describe('prompt templates', () => {
  it('starts with a few templates, Wrap up first', async () => {
    const [status, list] = await setup().call<PromptTemplate[]>('GET', '/templates');
    expect(status).toBe(200);
    expect(labels(list)).toEqual(['Wrap up', 'Review', 'Add tests', 'Explain', 'Open PR']);
    expect(list[0]?.text).toMatch(/^Wrap up: make sure everything is committed/);
    expect(list[1]?.text).toContain("the project's rules");
  });

  it('adds a template after the others, trimmed', async () => {
    const s = setup();
    s.db.delete(promptTemplates).run();
    const [status, first] = await s.call<PromptTemplate>('POST', '/templates', {
      label: ' Plan ',
      text: ' Plan it first. ',
    });
    expect(status).toBe(201);
    expect(first).toMatchObject({ label: 'Plan', text: 'Plan it first.', position: 1 });
    const [, second] = await s.call<PromptTemplate>('POST', '/templates', { label: 'Ship', text: 'Ship it.' });
    expect(second.position).toBe(2);
    expect(labels((await s.call<PromptTemplate[]>('GET', '/templates'))[1])).toEqual(['Plan', 'Ship']);
  });

  it('lists by position, then id', async () => {
    const s = setup();
    s.db.delete(promptTemplates).run();
    s.db
      .insert(promptTemplates)
      .values([
        { id: 'b', label: 'B', text: 'b', position: 1 },
        { id: 'c', label: 'C', text: 'c', position: 0 },
        { id: 'a', label: 'A', text: 'a', position: 1 },
      ])
      .run();
    expect(labels((await s.call<PromptTemplate[]>('GET', '/templates'))[1])).toEqual(['C', 'A', 'B']);
  });

  it('edits a label or text, keeping its place', async () => {
    const s = setup();
    const [status, edited] = await s.call<PromptTemplate>('PATCH', '/templates/tpl-review', { text: ' Look again. ' });
    expect(status).toBe(200);
    expect(edited).toEqual({ id: 'tpl-review', label: 'Review', text: 'Look again.', position: 2 });
    const [, renamed] = await s.call<PromptTemplate>('PATCH', '/templates/tpl-review', { label: 'Check' });
    expect(renamed).toMatchObject({ label: 'Check', text: 'Look again.' });
    expect(await s.call('PATCH', '/templates/tpl-review', {})).toEqual([200, renamed]);
    expect(await s.call('PATCH', '/templates/nope', { label: 'x' })).toEqual([404, { error: 'Not found' }]);
    expect(await s.call('PATCH', '/templates/nope', {})).toEqual([404, { error: 'Not found' }]);
  });

  it('refuses an empty or oversized template', async () => {
    const s = setup();
    const refused = [400, { error: 'A template needs a label (40 characters at most) and text' }];
    expect(await s.call('POST', '/templates', { label: '  ', text: 'x' })).toEqual(refused);
    expect(await s.call('POST', '/templates', { label: 'x', text: '' })).toEqual(refused);
    expect(await s.call('POST', '/templates', { label: 'x'.repeat(41), text: 'x' })).toEqual(refused);
    expect(await s.call('POST', '/templates', { label: 'x', text: 'x'.repeat(5001) })).toEqual(refused);
    expect(await s.call('POST', '/templates', '{')).toEqual(refused);
    expect(await s.call('PATCH', '/templates/tpl-review', { text: ' ' })).toEqual(refused);
    expect((await s.call('POST', '/templates', { label: 'x'.repeat(40), text: 'x'.repeat(5000) }))[0]).toBe(201);
  });

  it('removes a template', async () => {
    const s = setup();
    expect(await s.call('DELETE', '/templates/tpl-pr')).toEqual([200, { removed: true }]);
    expect(await s.call('DELETE', '/templates/tpl-pr')).toEqual([404, { error: 'Not found' }]);
    expect(labels((await s.call<PromptTemplate[]>('GET', '/templates'))[1])).not.toContain('Open PR');
  });
});
