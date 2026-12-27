import test from '@playwright/test';
import { routes } from '../../lib/utils/routes';
import { expect_0_gql, expect_1_gql, expect_to_be, goto } from '../../lib/utils/testsHelper';

test.describe('query document variables', () => {
  test('changed variables load the matching data', async ({ page }) => {
    await goto(page, routes.Variables);
    await expect_to_be(page, 'Bruce Willis');

    await expect_1_gql(page, 'button[id=user-2]');
    await expect_to_be(page, 'Samuel Jackson');

    // the first user came from the server and is in the cache now
    await expect_0_gql(page, 'button[id=user-1]');
    await expect_to_be(page, 'Bruce Willis');
  });
});
