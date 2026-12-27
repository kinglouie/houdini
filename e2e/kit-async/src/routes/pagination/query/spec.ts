import test, { expect } from '@playwright/test';
import { routes } from '../../../lib/utils/routes';
import { expect_0_gql, expect_1_gql, expect_to_be, goto } from '../../../lib/utils/testsHelper';

test.describe('paginated query document', () => {
  test('page.next appends the next page', async ({ page }) => {
    await goto(page, routes.Pagination_Query);
    await expect_to_be(page, 'Bruce Willis, Samuel Jackson');
    await expect_to_be(page, 'true', 'div[id=hasNext]');

    // the request only asks for the next page, the cache merges it into the list
    const response = await expect_1_gql(page, 'button[id=next]');
    expect(response).not.toContain('Bruce Willis');
    expect(response).toContain('Morgan Freeman');

    await expect_to_be(page, 'Bruce Willis, Samuel Jackson, Morgan Freeman, Tom Hanks');
  });

  test('hasNext follows the page info until the list ends', async ({ page }) => {
    await goto(page, routes.Pagination_Query);

    for (let i = 0; i < 3; i++) {
      await expect_to_be(page, 'true', 'div[id=hasNext]');
      await expect_1_gql(page, 'button[id=next]');
    }

    await expect_to_be(
      page,
      'Bruce Willis, Samuel Jackson, Morgan Freeman, Tom Hanks, Will Smith, Harrison Ford, Eddie Murphy, Clint Eastwood'
    );
    await expect_to_be(page, 'false', 'div[id=hasNext]');

    // at the end of the list, next sends nothing
    await expect_0_gql(page, 'button[id=next]');
  });

  test('refresh asks for everything that is loaded', async ({ page }) => {
    await goto(page, routes.Pagination_Query);
    await expect_1_gql(page, 'button[id=next]');

    const response = await expect_1_gql(page, 'button[id=refresh]');
    expect(response).toContain('Bruce Willis');
    expect(response).toContain('Tom Hanks');

    await expect_to_be(page, 'Bruce Willis, Samuel Jackson, Morgan Freeman, Tom Hanks');
  });
});
