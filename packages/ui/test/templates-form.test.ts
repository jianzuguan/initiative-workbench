import { describe, expect, it } from 'vitest';
import { templateProblem } from '../src/templates/form.ts';

describe('templateProblem', () => {
  it('needs a label and text', () => {
    expect(templateProblem('', 'x')).toBe('Give it a label and the text to insert.');
    expect(templateProblem('   ', 'x')).toBe('Give it a label and the text to insert.');
    expect(templateProblem('Wrap up', '  ')).toBe('Give it a label and the text to insert.');
    expect(templateProblem('Wrap up', 'Wrap it up.')).toBeUndefined();
  });

  it('keeps to the lengths the server accepts, after trimming', () => {
    expect(templateProblem(` ${'x'.repeat(40)} `, 'x')).toBeUndefined();
    expect(templateProblem('x'.repeat(41), 'x')).toBe('The label is too long: 40 characters at most.');
    expect(templateProblem('x', ` ${'y'.repeat(5000)} `)).toBeUndefined();
    expect(templateProblem('x', 'y'.repeat(5001))).toBe('The text is too long: 5,000 characters at most.');
  });
});
