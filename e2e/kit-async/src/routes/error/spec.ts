import test, { expect } from '@playwright/test';
import { routes } from '../../lib/utils/routes';
import {
  expect_1_gql,
  expect_to_be,
  goto,
  goto_expect_n_gql,
  navSelector
} from '../../lib/utils/testsHelper';

test.describe('query document errors', () => {
  test('the server renders the error boundary', async ({ request }) => {
    const html = await (await request.get(routes.Error)).text();

    expect(html).toContain('<div id="result">failed: User not found.</div>');
  });

  test('hydration keeps the error without asking again', async ({ page }) => {
    await goto_expect_n_gql(page, routes.Error, 0);

    await expect_to_be(page, 'failed: User not found.');
  });

  test('a failed query on navigation reaches the error boundary', async ({ page }) => {
    await goto(page, routes.Home);

    await expect_1_gql(page, navSelector(routes.Error));

    await expect_to_be(page, 'failed: User not found.');
  });
});
