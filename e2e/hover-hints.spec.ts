// Hover hints: every icon without words beside it says what it is when the pointer rests on it.
import { join } from 'node:path';
import { createSession, expect, shots, test } from './fixtures.ts';

test('icon buttons, tree icons and the status dot show a hint on hover', async ({ page, server }) => {
  const loose = await createSession(server.url, 'loose');
  const nested = await fetch(`${server.url}/api/nodes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Notes', parentId: loose }),
  });
  expect(nested.ok).toBe(true);
  await page.goto('/');

  // A toolbar icon button: the hint is its label.
  await page.getByRole('button', { name: 'New terminal', exact: true }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('New terminal');

  // A tree row's icon, then its expand chevron.
  await page.getByRole('treeitem').filter({ hasText: 'Notes' }).getByTestId('tree-row-icon').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Node');
  await page.getByRole('button', { name: /Collapse|Expand/ }).hover();
  await expect(page.getByRole('tooltip')).toHaveText(/Collapse|Expand/);

  // A chat's status dot.
  const chat = page.getByRole('treeitem').filter({ hasText: 'loose' });
  await chat.getByTestId('tree-row-icon').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Idle');

  // A row's hover actions, and its "more actions" menu button.
  await page.getByRole('button', { name: 'New node in loose' }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('New node in loose');
  await page.getByRole('button', { name: 'More actions for loose' }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('More actions for loose');
  await page.screenshot({ path: join(shots, 'hover-hints.png') });

  // The prompt box's own icon buttons.
  await chat.click();
  await page.getByRole('button', { name: 'Record voice' }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('Record voice');
  await page.getByLabel('Message').fill('hi');
  await page.getByRole('button', { name: 'Send', exact: true }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('Send');
});

test('the hint shows on keyboard focus too', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New node', exact: true }).focus();
  await expect(page.getByRole('tooltip')).toHaveText('New node');
});
