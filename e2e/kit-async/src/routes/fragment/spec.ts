import test, { expect } from '@playwright/test';
import { routes } from '../../lib/utils/routes';
import { expect_1_gql, expect_to_be, goto_expect_n_gql } from '../../lib/utils/testsHelper';

const names = (page: import('@playwright/test').Page) =>
  page.locator('ul[id=users] li').allTextContents();

test.describe('fragment documents', () => {
  test('the server renders fragment data', async ({ request }) => {
    const html = await (await request.get(routes.Fragment)).text();

    expect(html).toContain('<li>Bruce Willis (1955)</li>');
    expect(html).toContain('<li>Samuel Jackson (1948)</li>');
  });

  test('fragments hydrate without a query and follow the cache', async ({ page }) => {
    await goto_expect_n_gql(page, routes.Fragment, 0);
    expect(await names(page)).toEqual(['Bruce Willis (1955)', 'Samuel Jackson (1948)']);

    await expect_1_gql(page, 'button[id=mutate]');

    await expect.poll(() => names(page)).toEqual(['Seppe (1955)', 'Samuel Jackson (1948)']);
    await expect_to_be(page, 'Seppe (1955)', 'ul[id=stable] li');
  });
});
