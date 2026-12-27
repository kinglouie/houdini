import test from '@playwright/test';
import { routes } from '../../../lib/utils/routes';
import { expect_1_gql, expect_to_be, goto } from '../../../lib/utils/testsHelper';

test.describe('offset paginated query document', () => {
  test('page.next appends the next page', async ({ page }) => {
    await goto(page, routes.Pagination_Offset);
    await expect_to_be(page, 'Bruce Willis, Samuel Jackson');
    await expect_to_be(page, 'true', 'div[id=hasNext]');

    await expect_1_gql(page, 'button[id=next]');
    await expect_to_be(page, 'Bruce Willis, Samuel Jackson, Morgan Freeman, Tom Hanks');
    await expect_to_be(page, 'true', 'div[id=hasNext]');
  });

  test('a short page ends the list', async ({ page }) => {
    await goto(page, routes.Pagination_Offset);

    // offset lists have no page info: four pages of two fill the list
    for (let i = 0; i < 3; i++) {
      await expect_1_gql(page, 'button[id=next]');
    }
    await expect_to_be(page, 'true', 'div[id=hasNext]');

    // the next page comes back empty, so there is nothing more to load
    await expect_1_gql(page, 'button[id=next]');
    await expect_to_be(page, 'false', 'div[id=hasNext]');
  });
});
