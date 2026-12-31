import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test('all views have no WCAG A/AA or best-practice axe violations in every appearance', async ({ page }) => {
  await openApp(page);
  const views = ['Overview', 'NBA', 'NFL', 'Prop builder', 'Showdown', 'Quick Draw', 'Paper wallet', 'Evaluation'];

  for (const appearance of ['system', 'dark', 'light', 'high-contrast']) {
    await page.getByLabel('Appearance').selectOption(appearance);
    for (const view of views) {
      await page.getByRole('button', { name: view, exact: true }).click();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
        .analyze();
      expect(results.violations, `${view} ${appearance} axe violations`).toEqual([]);
    }
  }
});
