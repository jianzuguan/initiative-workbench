// Other servers: the switcher keeps them in this browser; a server token guards a server.
import { join } from 'node:path';
import { expect, makeHome, shots, startServer, stopServer, test } from './fixtures.ts';

test('the server switcher keeps other servers across a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Servers' }).click();
  await page.getByLabel('Server name').fill('Laptop');
  await page.getByLabel('Server address').fill('laptop.example:4317');
  await page.getByLabel('Server address').press('Enter');
  await expect(page.getByTestId('server').filter({ hasText: 'http://laptop.example:4317' })).toBeVisible();
  await page.screenshot({ path: join(shots, 'servers.png') });
  await page.reload();
  await page.getByRole('button', { name: 'Servers' }).click();
  await page.getByRole('button', { name: 'Remove Laptop' }).click();
  await expect(page.getByText('No other servers yet.')).toBeVisible();
});

test.describe('with a server token', () => {
  // Requests made before signing in are refused, and the browser logs each refusal.
  test.use({ expectedConsoleErrors: [/status of 401/] });

  test('the UI asks for it and then works', async ({ page }) => {
    const token = 'e2e-'.repeat(10);
    const guarded = startServer(makeHome().home, { IW_SERVER_TOKEN: token });
    try {
      const url = await guarded.url;
      expect((await fetch(`${url}/api/health`)).status).toBe(401);
      await page.goto(url);
      const field = page.getByLabel('Server token');
      await field.fill('wrong'.repeat(8));
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page.getByText("That token didn't work")).toBeVisible();
      await page.screenshot({ path: join(shots, 'sign-in.png') });
      await field.fill(token);
      await page.getByRole('button', { name: 'Sign in' }).click();
      // The panels load over HTTP, and "Connected" means the WebSocket took the token too.
      await expect(page.getByTestId('panel-tree')).toBeVisible();
      await expect(page.getByText('Connected')).toBeVisible();
      await page.getByRole('button', { name: 'Sign out' }).click();
      await expect(page.getByLabel('Server token')).toBeVisible();
    } finally {
      await stopServer(guarded.child);
    }
  });
});
