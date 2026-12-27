import test, { expect } from '@playwright/test';
import { routes } from '../../lib/utils/routes';
import { goto } from '../../lib/utils/testsHelper';

test.describe('subscription document', () => {
  test('renders null on the server, then follows the events', async ({ page }) => {
    // the server renders without an event
    const html = await (await page.request.get(routes.Subscription)).text();
    expect(html).toContain('no event');

    await goto(page, routes.Subscription);
    await expect(page.locator('#listening')).toHaveText('true');
    await expect(page.locator('#result')).toHaveText('no event');

    await page.click('#mutate-foo');
    await expect(page.locator('#result')).toHaveText('foo');

    await page.click('#mutate-bar');
    await expect(page.locator('#result')).toHaveText('bar');
  });

  test('closes the subscription when nothing reads it', async ({ page }) => {
    const sent: string[] = [];
    page.on('websocket', (socket) => {
      socket.on('framesent', (frame) => sent.push(String(frame.payload)));
    });

    await goto(page, routes.Subscription);
    await expect(page.locator('#listening')).toHaveText('true');
    await expect.poll(() => sent.some((frame) => frame.includes('"subscribe"'))).toBe(true);

    // leave the page: the resource loses its last reader and stops listening
    await page.click('a[href="/"]');
    await expect.poll(() => sent.some((frame) => frame.includes('"complete"'))).toBe(true);
  });

  test('for await iterates over the events', async ({ page }) => {
    await goto(page, routes.Subscription);
    await expect(page.locator('#listening')).toHaveText('true');

    await page.click('#collect');
    await page.click('#mutate-foo');
    await expect(page.locator('#result')).toHaveText('foo');
    await page.click('#mutate-bar');

    await expect(page.locator('#collected')).toHaveText('foo,bar');
  });
});
