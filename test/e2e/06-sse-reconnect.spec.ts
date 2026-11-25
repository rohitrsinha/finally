import { expect, test, type Page } from "@playwright/test";
import { startProxy, type Proxy } from "./proxy";

// setOffline does not sever an already-open EventSource in Chromium, so the
// browser talks to the app through a local TCP proxy that can cut connections.
let proxy: Proxy;

test.beforeAll(async () => {
  const target = new URL(process.env.BASE_URL ?? "http://localhost:8000");
  proxy = await startProxy(8001, target.hostname, Number(target.port || 80));
});

test.afterAll(async () => {
  await proxy.close();
});

test("stream reconnects after a network drop", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: proxy.url,
    viewport: { width: 1440, height: 900 },
  });
  const page: Page = await context.newPage();
  try {
    await page.goto("/");
    const indicator = page.getByTestId("connection-indicator");
    const price = page.getByTestId("price-AAPL");
    await expect(indicator).toHaveAttribute("data-status", "live", { timeout: 20_000 });
    await expect(price).toBeVisible();

    proxy.sever();
    await expect(indicator).not.toHaveAttribute("data-status", "live", { timeout: 12_000 });

    proxy.restore();
    await expect(indicator).toHaveAttribute("data-status", "live", { timeout: 25_000 });

    const after = await price.textContent();
    await expect.poll(async () => price.textContent(), { timeout: 15_000 }).not.toBe(after);
  } finally {
    proxy.restore();
    await context.close();
  }
});
