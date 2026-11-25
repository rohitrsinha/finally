import { expect, test } from "@playwright/test";
import { gotoLive } from "./helpers";

test("add and remove a ticker", async ({ page }) => {
  await gotoLive(page);

  await page.getByTestId("watchlist-add-input").fill("PYPL");
  await page.getByTestId("watchlist-add-button").click();
  await expect(page.getByTestId("watchlist-row-PYPL")).toBeVisible();

  // The new ticker must start streaming, not stay pending.
  await expect
    .poll(async () => (await page.getByTestId("price-PYPL").textContent()) ?? "", {
      timeout: 15_000,
    })
    .toMatch(/\d/);

  // The remove button is hover-revealed.
  await page.getByTestId("watchlist-row-PYPL").hover();
  await page.getByTestId("watchlist-remove-PYPL").click();
  await expect(page.getByTestId("watchlist-row-PYPL")).toHaveCount(0);

  // Removal persisted server-side.
  await page.reload();
  await gotoLive(page);
  await expect(page.getByTestId("watchlist-row-PYPL")).toHaveCount(0);
  await expect(page.locator('[data-testid^="watchlist-row-"]')).toHaveCount(10);
});
