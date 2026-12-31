import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test('Showdown is usable during initial source checks and its refresh control retries', async ({ page }) => {
  let sourceRequests = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/source-proxy') sourceRequests += 1;
  });

  await openApp(page, '/#/showdown', { waitForLoad: false, sourceProxyDelayMs: 300 });
  await expect(page.getByRole('heading', { name: 'Showdown lineup' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Showdown uses only the contest details' })).toBeVisible();
  await page.getByLabel('Salary cap (USD)').fill('100');
  await expect(page.getByLabel('Salary cap (USD)')).toHaveValue('100');
  await expect(page.getByRole('status').filter({ hasText: 'Showdown uses only the contest details' })).toBeHidden();

  const refreshButton = page.locator('.refresh-button');
  const requestsBeforeRefresh = sourceRequests;
  await refreshButton.click();
  await expect(refreshButton).toBeDisabled();
  await expect(refreshButton).toBeEnabled();
  expect(sourceRequests).toBeGreaterThan(requestsBeforeRefresh);
  await expect(page.getByRole('heading', { name: 'Showdown lineup' })).toBeVisible();
});

test('NBA and NFL research show distinct unavailable and retryable source states', async ({ page }) => {
  await openApp(page, '/#/nba');
  await expect(page.getByRole('heading', { name: 'NBA research' })).toBeVisible();
  const nbaEvents = page.getByRole('region', { name: 'NBA event source' });
  await expect(nbaEvents).toContainText('Data unavailable');
  await expect(nbaEvents).toContainText('No licensed NBA schedule');

  await page.getByRole('button', { name: 'NFL', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'NFL research' })).toBeVisible();
  const nflEvents = page.getByRole('region', { name: 'NFL event source' });
  await expect(nflEvents).toContainText('Could not load this data');
  await expect(nflEvents).toContainText('HTTP 503');
  await expect(nflEvents.getByRole('button', { name: 'Try again' })).toBeEnabled();
});

test('high-contrast keyboard focus and narrow-screen layout remain usable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('parlayiq.user-settings.v1', JSON.stringify({
    appearance: 'high-contrast', showdown: { salaryCapCents: null, players: [] },
  })));
  await openApp(page, '/#/builder');
  await page.setViewportSize({ width: 320, height: 800 });
  await expect(page.getByRole('heading', { name: 'Prop builder' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('aria-label'))).toBe('ParlayIQ home');
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineColor)).toBe('rgb(255, 237, 0)');

  await page.getByLabel('Appearance').selectOption('light');
  await expect(page.locator('.app-shell')).toHaveClass(/appearance-light/);
  expect(await page.evaluate(() => localStorage.getItem('parlayiq.user-settings.v1'))).toContain('"appearance":"light"');
  await page.getByLabel('Appearance').focus();
  await page.keyboard.press('Tab');
  expect(await page.locator('.refresh-button').evaluate(element => element.matches(':focus-visible'))).toBe(true);
  expect(await page.locator('.refresh-button').evaluate(element => getComputedStyle(element).boxShadow)).toContain('rgb(0, 95, 204)');

  for (const appearance of ['dark', 'system', 'high-contrast']) {
    await page.getByLabel('Appearance').selectOption(appearance);
    await expect(page.locator('.app-shell')).toHaveClass(new RegExp(`appearance-${appearance}`));
  }
});
