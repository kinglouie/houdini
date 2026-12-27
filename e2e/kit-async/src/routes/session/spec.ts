import test, { expect } from '@playwright/test';
import { routes } from '../../lib/utils/routes';

test.describe('query documents on the server', () => {
  test('each request renders with its own session', async ({ playwright, baseURL }) => {
    const tokens = Array.from({ length: 10 }, (_, i) => `async-token-${i}`);

    const pages = await Promise.all(
      tokens.map(async (token) => {
        const request = await playwright.request.newContext({
          baseURL,
          extraHTTPHeaders: { cookie: `houdini-session-token=${token}` }
        });
        const html = await (await request.get(routes.Session)).text();
        await request.dispose();
        return html;
      })
    );

    pages.forEach((html, i) => {
      expect(html).toContain(`<div id="result">${tokens[i]}</div>`);
    });
  });
});
