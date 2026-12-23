import { describe, expect, it } from 'vitest';
import { clicksCard } from '../src/design-system/clickThrough.ts';

/** A stand-in for a DOM element: `closest` finds a control only if the click sat inside one. */
const at = (control?: string) => ({
  closest: (selector: string) => (control && selector.split(', ').includes(control) ? {} : null),
});

describe('clicksCard', () => {
  it('opens on a click on the card body', () => {
    expect(clicksCard(at(), false)).toBe(true);
  });

  it('leaves clicks on controls to the control', () => {
    for (const control of [
      'button',
      'a',
      'input',
      'textarea',
      'select',
      'label',
      '[role="button"]',
      '[contenteditable="true"]',
    ]) {
      expect(clicksCard(at(control), false)).toBe(false);
    }
  });

  it('does not open when the click ends a text selection', () => {
    expect(clicksCard(at(), true)).toBe(false);
  });

  it('does not open without a target', () => {
    expect(clicksCard(null, false)).toBe(false);
  });
});
