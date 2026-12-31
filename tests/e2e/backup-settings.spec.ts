import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test('backup export preserves settings and confirmed legacy archives, then settings can be restored', async ({ page }) => {
  const legacyKey = 'parlayiq.quickdraw-predictions.v1';
  const rawLegacy = '{ "oldFormat": true, "status": "unknown" }';
  await page.addInitScript(({ key, raw }) => localStorage.setItem(key, raw), { key: legacyKey, raw: rawLegacy });
  await openApp(page, '/#/wallet');

  await page.getByRole('button', { name: 'Review legacy records from this browser' }).click();
  await expect(page.getByRole('heading', { name: 'Review legacy records' })).toBeVisible();
  await expect(page.getByText(legacyKey)).toBeVisible();
  await page.getByRole('button', { name: 'Confirm archive of these records' }).click();
  await expect(page.getByText('Legacy records were archived exactly as stored. They were not converted or deleted.')).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), legacyKey)).toBe(rawLegacy);

  await page.getByLabel('Appearance').selectOption('high-contrast');
  await page.getByRole('button', { name: 'Showdown', exact: true }).click();
  await page.getByLabel('Salary cap (USD)').fill('100');
  await page.getByLabel('Player name').fill('Name from contest sheet');
  await page.getByLabel('Slot label').fill('CPT');
  await page.getByLabel('Salary (USD)').fill('50');
  await page.getByRole('button', { name: 'Add supplied player' }).click();
  await expect(page.getByText('Added user-supplied lineup data and saved the draft locally.')).toBeVisible();

  await page.getByRole('button', { name: 'Paper wallet', exact: true }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('parlayiq-backup.json');
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const exported = JSON.parse(await readFile(filePath!, 'utf8')) as {
    settings: { appearance: string; showdown: { players: Array<{ name: string; salaryCents: number }> } };
    legacyArchives: Array<{ sourceKey: string; rawJson: string }>;
  };
  expect(exported.settings.appearance).toBe('high-contrast');
  expect(exported.settings.showdown.players).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'Name from contest sheet', salaryCents: 5000 }),
  ]));
  expect(exported.legacyArchives).toEqual(expect.arrayContaining([
    expect.objectContaining({ sourceKey: legacyKey, rawJson: rawLegacy }),
  ]));

  await page.getByLabel('Appearance').selectOption('light');
  await page.getByLabel('Review backup').setInputFiles(filePath!);
  await expect(page.getByRole('heading', { name: 'Confirm backup import' })).toBeVisible();
  await expect(page.getByText(/1 manually entered Showdown row/)).toBeVisible();
  await page.getByLabel('Appearance and Showdown draft').selectOption({ label: 'Replace appearance and Showdown draft' });
  await page.getByRole('button', { name: 'Confirm selected backup changes' }).click();

  await expect(page.getByLabel('Appearance')).toHaveValue('high-contrast');
  expect(await page.evaluate(key => localStorage.getItem(key), legacyKey)).toBe(rawLegacy);
  const archives = await page.evaluate(() => JSON.parse(localStorage.getItem('parlayiq.legacy-archives.v1') ?? '[]') as Array<{ rawJson: string }>);
  expect(archives).toEqual(expect.arrayContaining([expect.objectContaining({ rawJson: rawLegacy })]));
  await page.getByRole('button', { name: 'Showdown', exact: true }).click();
  await expect(page.getByText('Name from contest sheet')).toBeVisible();
});
