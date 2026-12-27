import test from '@playwright/test';
import { routes } from '../../lib/utils/routes';
import {
  expect_0_gql,
  expect_1_gql,
  expect_to_be,
  goto,
  goto_expect_n_gql
} from '../../lib/utils/testsHelper';
import { navSelector } from '../../lib/utils/testsHelper';

test.describe('documents in load functions', () => {
  test('a universal load reuses the server response during hydration', async ({ page }) => {
    await goto_expect_n_gql(page, routes.Load_Universal, 0);

    await expect_to_be(page, 'Bruce Willis');
  });

  test('a universal load queries from the browser on navigation', async ({ page }) => {
    await goto(page, routes.Home);

    await expect_1_gql(page, navSelector(routes.Load_Universal));

    await expect_to_be(page, 'Bruce Willis');
  });

  test('a server load queries on the server, also on navigation', async ({ page }) => {
    await goto_expect_n_gql(page, routes.Load_Server, 0);
    await expect_to_be(page, 'Samuel Jackson');

    await goto(page, routes.Home);
    await expect_0_gql(page, navSelector(routes.Load_Server));

    await expect_to_be(page, 'Samuel Jackson');
  });
});
