import { expect, test } from "@playwright/test";
import { gotoLive, readUsd } from "./helpers";

test("buy then sell shares", async ({ page }) => {
  await gotoLive(page);
  const cash = page.getByTestId("header-cash");
  const cash0 = await readUsd(cash);

  await page.getByTestId("trade-ticker-input").fill("AAPL");
  await page.getByTestId("trade-quantity-input").fill("5");
  await page.getByTestId("trade-buy-button").click();

  await expect(page.getByTestId("position-row-AAPL")).toBeVisible();
  await expect(page.getByTestId("position-qty-AAPL")).toHaveAttribute("data-value", "5");
  await expect.poll(() => readUsd(cash)).toBeLessThan(cash0);
  const cash1 = await readUsd(cash);

  await page.getByTestId("trade-ticker-input").fill("AAPL");
  await page.getByTestId("trade-quantity-input").fill("5");
  await page.getByTestId("trade-sell-button").click();

  await expect(page.getByTestId("position-row-AAPL")).toHaveCount(0);
  await expect.poll(() => readUsd(cash)).toBeGreaterThan(cash1);
  await expect(page.getByTestId("trade-error")).toHaveCount(0);
});
