import type { Page } from '@playwright/test';

/** Direct sessions are a view option of the session list; Happier sessions are what it shows otherwise. */
export async function showDirectSessionsInList(page: Page): Promise<void> {
  await page.locator('[data-testid="session-list-ordering-menu-trigger"]:visible').first().click({ timeout: 120_000 });
  await page.getByTestId('session-list-show-direct-sessions').click();
  await page.locator('[data-testid="sessions-list-direct-filter"]:visible').first().waitFor({ timeout: 60_000 });
}

export async function showHappierSessionsInList(page: Page): Promise<void> {
  await page.locator('[data-testid="sessions-list-direct-filter"]:visible').first().click({ timeout: 60_000 });
}
