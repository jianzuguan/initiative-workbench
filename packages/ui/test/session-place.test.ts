import { describe, expect, it } from 'vitest';
import { branchLabel } from '../src/conversation/session-place.ts';

describe('branchLabel', () => {
  it('is undefined until git has answered', () => {
    expect(branchLabel(undefined)).toBeUndefined();
  });

  it('names the branch', () => {
    expect(branchLabel({ branch: 'feature/x', detachedAt: null })).toBe('feature/x');
  });

  it('gives the commit when HEAD is detached', () => {
    expect(branchLabel({ branch: null, detachedAt: '1a2b3c4' })).toBe('detached at 1a2b3c4');
  });

  it('is null outside a git repo', () => {
    expect(branchLabel({ branch: null, detachedAt: null })).toBeNull();
  });
});
