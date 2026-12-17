// Claude sign-in from the app. The fake engine is always signed in, so the account API is played
// by the test: signed out → Claude Code's sign-in shows its link → a pasted code finishes it.
import { join } from 'node:path';
import type { ClaudeAccount } from '@iw/shared';
import { expect, shots, test } from './fixtures.ts';

const signedOut: ClaudeAccount = {
  signedIn: false,
  method: 'none',
  email: null,
  canSignIn: true,
  note: null,
  login: { state: 'idle' },
};

test('signing in shows the link, takes the code, and the strip goes away', async ({ page }) => {
  let account = signedOut;
  const codes: string[] = [];
  await page.route('**/api/account', (route) => route.fulfill({ json: account }));
  await page.route('**/api/account/login', (route) => {
    account = { ...signedOut, login: { state: 'waiting', url: 'https://claude.ai/oauth/authorize?e2e=1' } };
    return route.fulfill({ json: {} });
  });
  await page.route('**/api/account/login/code', (route) => {
    codes.push((route.request().postDataJSON() as { code: string }).code);
    account = { ...signedOut, signedIn: true, method: 'claude.ai' };
    return route.fulfill({ json: {} });
  });

  await page.goto('/');
  const strip = page.getByTestId('claude-sign-in');
  await expect(strip.getByText("Claude isn't signed in.", { exact: false })).toBeVisible();
  await page.screenshot({ path: join(shots, 'claude-signed-out.png') });
  await strip.getByRole('button', { name: 'Sign in to Claude' }).click();
  await expect(strip.getByRole('link', { name: 'Open the Claude sign-in page' })).toHaveAttribute(
    'href',
    'https://claude.ai/oauth/authorize?e2e=1',
  );
  await strip.getByLabel('Code from Claude').fill('  e2e-code  ');
  await page.screenshot({ path: join(shots, 'claude-waiting.png') });
  await strip.getByRole('button', { name: 'Finish sign-in' }).click();
  await expect(strip).toHaveCount(0);
  expect(codes).toEqual(['e2e-code']);
});
