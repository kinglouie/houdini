import test, { expect } from '@playwright/test';
import { routes } from '../../lib/utils/routes';
import {
  expect_1_gql,
  expect_to_be,
  goto,
  goto_expect_n_gql,
  navSelector
} from '../../lib/utils/testsHelper';

test.describe('query documents', () => {
  test('server renders the awaited data', async ({ request }) => {
    const html = await (await request.get(routes.Query)).text();

    expect(html).toContain('<div id="result">Bruce Willis</div>');
  });

  test('hydration reuses the server result', async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        problems.push(message.text());
      }
    });

    await goto_expect_n_gql(page, routes.Query, 0);

    await expect_to_be(page, 'Bruce Willis');
    // custom scalars survive the trip from the server to the browser
    await expect_to_be(page, '1955', 'div[id=birth-year]');
    expect(problems).toEqual([]);
  });

  test('client-side navigation sends one query', async ({ page }) => {
    await goto(page, routes.Home);

    await expect_1_gql(page, navSelector(routes.Query));

    await expect_to_be(page, 'Bruce Willis');
  });
});
