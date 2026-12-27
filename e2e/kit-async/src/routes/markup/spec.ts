import test, { expect } from '@playwright/test';
import { routes } from '../../lib/utils/routes';
import { expect_n_gql, goto, goto_expect_n_gql, navSelector } from '../../lib/utils/testsHelper';

test.describe('query documents in markup', () => {
  test('each block awaits one query per item on the server', async ({ page }) => {
    await goto_expect_n_gql(page, routes.Markup, 0);

    const names = await page.locator('ul[id=users] li').allTextContents();
    expect(names).toEqual(['Bruce Willis', 'Samuel Jackson', 'Morgan Freeman']);
  });

  test('client-side navigation sends one query per item', async ({ page }) => {
    await goto(page, routes.Home);

    await expect_n_gql(page, navSelector(routes.Markup), 3);

    const names = await page.locator('ul[id=users] li').allTextContents();
    expect(names).toEqual(['Bruce Willis', 'Samuel Jackson', 'Morgan Freeman']);
  });
});
