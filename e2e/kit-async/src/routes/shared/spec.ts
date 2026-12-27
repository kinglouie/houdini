import test from '@playwright/test';
import { routes } from '../../lib/utils/routes';
import {
  expect_1_gql,
  expect_to_be,
  goto,
  goto_expect_n_gql,
  navSelector
} from '../../lib/utils/testsHelper';

test.describe('a query document in several components', () => {
  test('hydration needs no query', async ({ page }) => {
    await goto_expect_n_gql(page, routes.Shared, 0);

    await expect_to_be(page, 'Bruce Willis', 'div[id=first]');
    await expect_to_be(page, 'Bruce Willis', 'div[id=second]');
  });

  test('client-side navigation sends the query once', async ({ page }) => {
    await goto(page, routes.Home);

    await expect_1_gql(page, navSelector(routes.Shared));

    await expect_to_be(page, 'Bruce Willis', 'div[id=first]');
    await expect_to_be(page, 'Bruce Willis', 'div[id=second]');
  });
});
