import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test('primary views have no WCAG A/AA or best-practice axe violations in every appearance', async ({ page }) => {
  await openApp(page);

  for (const appearance of ['system', 'dark', 'light', 'high-contrast']) {
    await page.getByLabel('Appearance').selectOption(appearance);
    for (const view of ['overview', 'builder', 'showdown', 'wallet']) {
      if (view !== 'overview') {
        const label = view === 'builder' ? 'Prop builder' : view === 'wallet' ? 'Paper wallet' : 'Showdown';
        await page.getByRole('button', { name: label, exact: true }).click();
      } else if (appearance !== 'system') {
        await page.getByRole('button', { name: 'Overview', exact: true }).click();
      }
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
        .analyze();
      expect(results.violations, `${view} ${appearance} axe violations`).toEqual([]);
    }
  }
});
