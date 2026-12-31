import { expect, test } from '@playwright/test';
import { createWallet, openApp } from './helpers';

test('manual builder line can be saved to the local paper wallet with its provenance', async ({ page }) => {
  await openApp(page);
  await createWallet(page);
  await page.getByRole('button', { name: 'Prop builder', exact: true }).click();

  await page.getByLabel('Away team name').fill('Rochester Comets');
  await page.getByLabel('Home team name').fill('Lake City Owls');
  await page.getByLabel('Event date and local start time').fill('2027-01-15T19:30');
  await expect(page.getByLabel('Event time zone')).toHaveValue('America/New_York');
  await page.getByLabel('Event time zone').selectOption('America/Los_Angeles');
  await page.getByLabel('Player name').fill('Avery Example');
  await page.getByLabel('Player team').fill('Rochester Comets');
  await page.getByLabel('Line', { exact: true }).fill('18.5');
  await page.getByRole('button', { name: 'Add manual line' }).click();

  await expect(page.getByText('Avery Example · over 18.5 points')).toBeVisible();
  await expect(page.getByText('joint probability and payout not calculated')).toBeVisible();
  await page.getByLabel('Paper stake in USD').fill('6');
  await page.getByRole('button', { name: 'Save paper entry' }).click();
  await expect(page.getByText('Saved to the local paper wallet. This did not place a wager.')).toBeVisible();

  await page.getByRole('button', { name: 'Paper wallet', exact: true }).click();
  await expect(page.getByText('1 leg · $6.00')).toBeVisible();
  await expect(page.getByText(/Avery Example · points · over 18.5/)).toBeVisible();
  await expect(page.getByText(/Rochester Comets at Lake City Owls/)).toBeVisible();
  await expect(page.getByText(/Entered by user · user entered · captured/)).toBeVisible();
  await expect(page.getByText(/entered in America\/Los_Angeles/)).toBeVisible();
  await expect(page.getByText(/selection open/)).toBeVisible();
  const savedSelection = await page.evaluate(() => {
    const wallet = JSON.parse(localStorage.getItem('parlayiq.paper-wallet.v2') ?? 'null') as {
      entries: Array<{ legs: Array<{ selection: { eventStartsAtUtc: string; eventTimeZoneId?: string } }> }>;
    } | null;
    return wallet?.entries[0]?.legs[0]?.selection;
  });
  expect(savedSelection).toMatchObject({ eventStartsAtUtc: '2027-01-16T03:30:00.000Z', eventTimeZoneId: 'America/Los_Angeles' });
});

test('a ten-leg manual paper ticket is capped, labelled, and saved intact', async ({ page }) => {
  await openApp(page);
  await createWallet(page, '50');
  await page.getByRole('button', { name: 'Prop builder', exact: true }).click();
  await page.getByLabel('Away team name').fill('Rochester Comets');
  await page.getByLabel('Home team name').fill('Lake City Owls');
  await page.getByLabel('Event date and local start time').fill('2027-01-15T19:30');
  await page.getByLabel('Player team').fill('Rochester Comets');

  for (let index = 1; index <= 10; index += 1) {
    await page.getByLabel('Player name').fill(`Manual player ${index}`);
    await page.getByLabel('Line', { exact: true }).fill(String(index + 0.5));
    await page.getByRole('button', { name: 'Add manual line' }).click();
  }
  await expect(page.getByText('10 of 10 manual legs · joint probability and payout not calculated')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'maximum of 10 legs' })).toBeVisible();
  await page.getByLabel('Player name').fill('Manual player 11');
  await page.getByLabel('Line', { exact: true }).fill('11.5');
  await expect(page.getByRole('button', { name: 'Add manual line' })).toBeDisabled();

  await page.getByLabel('Paper stake in USD').fill('10');
  await page.getByRole('button', { name: 'Save paper entry' }).click();
  await page.getByRole('button', { name: 'Paper wallet', exact: true }).click();
  await expect(page.getByText('10 legs · $10.00')).toBeVisible();
  await expect(page.locator('.wallet-entry').getByRole('listitem')).toHaveCount(10);
  await expect(page.getByText(/Manual player 10 · points · over 10.5/)).toBeVisible();
});

test('manual event input rejects ambiguous and nonexistent local clock times', async ({ page }) => {
  await openApp(page, '/#/builder');
  await page.getByLabel('Away team name').fill('Away');
  await page.getByLabel('Home team name').fill('Home');
  await page.getByLabel('Player name').fill('Player from user');
  await page.getByLabel('Line', { exact: true }).fill('4.5');

  await page.getByLabel('Event date and local start time').fill('2027-03-14T02:30');
  await expect(page.getByRole('alert').filter({ hasText: 'Daylight-saving gaps' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add manual line' })).toBeDisabled();
  await page.getByLabel('Event date and local start time').fill('2027-11-07T01:30');
  await expect(page.getByRole('alert').filter({ hasText: 'Daylight-saving gaps' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add manual line' })).toBeDisabled();

  await page.getByLabel('Event time zone').selectOption('UTC');
  await expect(page.getByRole('alert').filter({ hasText: 'Daylight-saving gaps' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add manual line' })).toBeEnabled();
});
