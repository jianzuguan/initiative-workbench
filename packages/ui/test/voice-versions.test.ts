import { describe, expect, it } from 'vitest';
import { appendText, polishSource, transcriptVersions } from '../src/voice/versions.ts';

describe('transcriptVersions', () => {
  it('offers the tidied text first and the raw text when they differ', () => {
    expect(transcriptVersions({ raw: ' um add a test ', tidy: 'Add a test.' })).toEqual([
      { key: 'tidy', label: 'Tidied', text: 'Add a test.' },
      { key: 'raw', label: 'As heard', text: 'um add a test' },
    ]);
  });

  it('offers one version when tidying changed nothing', () => {
    expect(transcriptVersions({ raw: ' Add a test. ', tidy: 'Add a test.' })).toEqual([
      { key: 'tidy', label: 'Tidied', text: 'Add a test.' },
    ]);
  });
});

describe('Claude-polished version', () => {
  it('comes first once asked for, before the tidied and raw ones', () => {
    expect(transcriptVersions({ raw: 'um add a test', tidy: 'Add a test.' }, 'Please add a test.')).toEqual([
      { key: 'polished', label: 'Polished by Claude', text: 'Please add a test.' },
      { key: 'tidy', label: 'Tidied', text: 'Add a test.' },
      { key: 'raw', label: 'As heard', text: 'um add a test' },
    ]);
    expect(transcriptVersions({ raw: 'Hi.', tidy: 'Hi.' }, '').map((v) => v.key)).toEqual(['polished', 'tidy']);
  });

  it('polishes the tidied text, or what was heard when tidying left nothing', () => {
    expect(polishSource({ raw: 'um add a test', tidy: 'Add a test.' })).toBe('Add a test.');
    expect(polishSource({ raw: ' [music] ', tidy: '' })).toBe('[music]');
  });
});

describe('appendText', () => {
  it('uses the spoken text in an empty box', () => {
    expect(appendText('', 'Hello.')).toBe('Hello.');
    expect(appendText('  \n', 'Hello.')).toBe('Hello.');
  });

  it('adds it on a new line after existing text, without trailing blanks', () => {
    expect(appendText('First line.  \n', 'Second.')).toBe('First line.\nSecond.');
    expect(appendText('  keep leading', 'Next.')).toBe('  keep leading\nNext.');
  });
});
