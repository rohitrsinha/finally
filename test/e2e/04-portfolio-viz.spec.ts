import { expect, test } from "@playwright/test";
import { gotoLive } from "./helpers";

test("heatmap and P&L chart render after a trade", async ({ page }) => {
  await gotoLive(page);

  await page.getByTestId("trade-ticker-input").fill("NVDA");
  await page.getByTestId("trade-quantity-input").fill("3");
  await page.getByTestId("trade-buy-button").click();
  await expect(page.getByTestId("position-row-NVDA")).toBeVisible();

  await expect(page.getByTestId("heatmap")).toBeVisible();
  const tile = page.getByTestId("heatmap-tile-NVDA");
  await expect(tile).toBeVisible();
  // Never assert a specific color: P&L sign depends on simulator drift.
  await expect(tile).toHaveAttribute("data-sign", /^(up|down|flat|gain|loss|neutral|positive|negative|zero)$/);

  await expect(page.getByTestId("pnl-chart")).toBeVisible();
  await expect(page.getByTestId("pnl-waiting")).toHaveCount(0);
  await expect(page.getByTestId("pnl-error")).toHaveCount(0);
});
