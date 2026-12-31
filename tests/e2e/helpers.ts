import { expect, type Page } from '@playwright/test';

/** Provider requests are intentionally unavailable so E2E runs never depend on live feeds. */
export async function openApp(page: Page, path = '/#/overview', options: { waitForLoad?: boolean; sourceProxyDelayMs?: number } = {}) {
  await page.route('**/api/source-proxy**', async route => {
    if (options.sourceProxyDelayMs) await new Promise(resolve => setTimeout(resolve, options.sourceProxyDelayMs));
    await route.fulfill({
    status: 503,
    contentType: 'text/plain',
    body: 'Unavailable in deterministic browser test',
    });
  });
  await page.route('https://**/*', route => route.fulfill({
    status: 503,
    contentType: 'text/plain',
    body: 'Unavailable in deterministic browser test',
  }));
  await page.goto(path);
  if (options.waitForLoad !== false) await expect(page.getByRole('heading', { name: 'Checking research sources' })).toBeHidden();
}

export async function createWallet(page: Page, amount = '25') {
  await page.getByRole('button', { name: 'Paper wallet', exact: true }).click();
  await page.getByLabel('Opening balance in USD').fill(amount);
  await page.getByRole('button', { name: 'Create local wallet' }).click();
  await expect(page.getByRole('heading', { name: 'Entry history' })).toBeVisible();
}
