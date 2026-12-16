import { describe, expect, it } from 'vitest';
import { CreatePromptTemplateRequest, PromptTemplate, UpdatePromptTemplateRequest } from '../src/index.ts';

const ok = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('prompt templates contract', () => {
  it('trims a new template and bounds its label and text', () => {
    expect(CreatePromptTemplateRequest.parse({ label: ' Wrap up ', text: ' Wrap it up. ' })).toEqual({
      label: 'Wrap up',
      text: 'Wrap it up.',
    });
    expect(ok(CreatePromptTemplateRequest, { label: ' ', text: 'x' })).toBe(false);
    expect(ok(CreatePromptTemplateRequest, { label: 'x', text: ' ' })).toBe(false);
    expect(ok(CreatePromptTemplateRequest, { label: 'x'.repeat(40), text: 'y'.repeat(5000) })).toBe(true);
    expect(ok(CreatePromptTemplateRequest, { label: ` ${'x'.repeat(40)} `, text: 'y' })).toBe(true);
    expect(ok(CreatePromptTemplateRequest, { label: 'x'.repeat(41), text: 'y' })).toBe(false);
    expect(ok(CreatePromptTemplateRequest, { label: 'x', text: 'y'.repeat(5001) })).toBe(false);
    expect(ok(CreatePromptTemplateRequest, { label: 'x' })).toBe(false);
  });

  it('changes either part, with the same bounds', () => {
    expect(UpdatePromptTemplateRequest.parse({ text: ' New. ' })).toEqual({ text: 'New.' });
    expect(UpdatePromptTemplateRequest.parse({})).toEqual({});
    expect(ok(UpdatePromptTemplateRequest, { label: '' })).toBe(false);
    expect(ok(UpdatePromptTemplateRequest, { text: 'y'.repeat(5001) })).toBe(false);
  });

  it('describes a stored template', () => {
    expect(ok(PromptTemplate, { id: 't', label: 'L', text: 'T', position: 1 })).toBe(true);
    expect(ok(PromptTemplate, { id: 't', label: 'L', text: 'T', position: 1.5 })).toBe(false);
    expect(ok(PromptTemplate, { id: 't', label: 'L', text: 'T' })).toBe(false);
  });
});
