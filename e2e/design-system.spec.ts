// The design system catalogue renders every entry without errors.
import { join } from 'node:path';
import { expect, shots, test } from './fixtures.ts';

test('the catalogue renders every entry', async ({ page }) => {
  await page.goto('/design-system.html');
  await expect(page.getByTestId('catalogue')).toBeVisible();
  // At least 13 entries.
  await expect(page.getByTestId(/^entry-/).nth(12)).toBeVisible();
  await page.screenshot({ path: join(shots, 'design-system.png'), fullPage: true });
});
