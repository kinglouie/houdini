import test, { expect } from '@playwright/test';
import { routes } from '../../../lib/utils/routes';
import { expect_1_gql, expect_to_be, goto } from '../../../lib/utils/testsHelper';

test.describe('paginated fragment document', () => {
  test('page(data).next loads the next page of the fragment', async ({ page }) => {
    await goto(page, routes.Pagination_Fragment);
    await expect_to_be(page, 'Bruce Willis, Samuel Jackson');
    await expect_to_be(page, 'true', 'div[id=hasNext]');

    // the pagination query asks for the user by id
    const response = await expect_1_gql(page, 'button[id=next]');
    expect(response).toContain('Morgan Freeman');

    await expect_to_be(page, 'Bruce Willis, Samuel Jackson, Morgan Freeman, Tom Hanks');
  });
});
