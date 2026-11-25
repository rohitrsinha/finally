import { expect, test } from "@playwright/test";
import { DEFAULT_TICKERS, gotoLive } from "./helpers";

test("fresh start shows default watchlist, $10k and live prices", async ({ page }) => {
  await gotoLive(page);

  await expect(page.locator('[data-testid^="watchlist-row-"]')).toHaveCount(10);
  for (const t of DEFAULT_TICKERS) {
    await expect(page.getByTestId(`watchlist-row-${t}`)).toBeVisible();
  }

  await expect(page.getByTestId("header-cash")).toHaveText("$10,000.00");
  await expect(page.getByTestId("header-total-value")).toHaveText("$10,000.00");
  await expect(page.getByTestId("data-source-badge")).toBeVisible();

  const first = await page.getByTestId("price-AAPL").textContent();
  await expect
    .poll(async () => page.getByTestId("price-AAPL").textContent(), { timeout: 15_000 })
    .not.toBe(first);

  await expect(page.getByTestId("sparkline-AAPL")).toBeAttached({ timeout: 15_000 });
});
