import test from '@playwright/test';
import { routes } from '../../lib/utils/routes';
import { expect_1_gql, expect_to_be, goto } from '../../lib/utils/testsHelper';

test.describe('mutation documents', () => {
  test('a mutation reports pending, resolves to its data and updates queries', async ({ page }) => {
    await goto(page, routes.Mutation);

    await expect_to_be(page, 'Bruce Willis');
    await expect_to_be(page, '0', 'div[id=pending]');

    // the api waits 300ms, so the pending count is visible
    await page.click('button[id=mutate]');
    await expect_to_be(page, '1', 'div[id=pending]');

    await expect_1_gql(page, null);

    await expect_to_be(page, '0', 'div[id=pending]');
    await expect_to_be(page, 'Seppe', 'div[id=returned]');
    await expect_to_be(page, 'Seppe');
    await expect_to_be(page, 'Seppe', 'div[id=current]');
  });
});
