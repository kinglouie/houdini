import test from '@playwright/test';
import { routes } from '../../lib/utils/routes';
import { expect_1_gql, expect_to_be, goto } from '../../lib/utils/testsHelper';

test.describe('query document refresh', () => {
  test('refresh sends the query again and reports loading', async ({ page }) => {
    await goto(page, routes.Refresh);
    await expect_to_be(page, 'Bruce Willis');
    await expect_to_be(page, 'false', 'div[id=loading]');

    // the api waits 300ms, so loading is visible while the request runs
    await page.click('button[id=refresh]');
    await expect_to_be(page, 'true', 'div[id=loading]');

    await expect_1_gql(page, null);
    await expect_to_be(page, 'false', 'div[id=loading]');
    await expect_to_be(page, 'Bruce Willis');
  });
});
