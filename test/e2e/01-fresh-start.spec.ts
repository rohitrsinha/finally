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

  // data-price is only set once a real SSE tick has arrived (the placeholder has none),
  // so capture the first real price before asserting that it changes.
  const price = page.getByTestId("price-AAPL");
  await expect(price).toHaveAttribute("data-price", /\d/, { timeout: 15_000 });
  const first = await price.getAttribute("data-price");
  await expect
    .poll(async () => price.getAttribute("data-price"), { timeout: 15_000 })
    .not.toBe(first);

  // The sparkline <svg> renders even with 0 points; require it to actually fill in.
  await expect
    .poll(
      async () => Number(await page.getByTestId("sparkline-AAPL").getAttribute("data-points")),
      { timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(2);
});
