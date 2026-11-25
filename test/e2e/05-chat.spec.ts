import { expect, test } from "@playwright/test";
import { gotoLive } from "./helpers";

test.describe.serial("mocked AI chat", () => {
  test("chat trade executes and shows inline", async ({ page }) => {
    await gotoLive(page);
    await expect(page.getByTestId("chat-panel")).toBeVisible();

    const n0 = await page.getByTestId("chat-message").count();
    await page.getByTestId("chat-input").fill("buy 2 MSFT");
    await page.getByTestId("chat-send").click();

    await expect.poll(() => page.getByTestId("chat-message").count()).toBeGreaterThanOrEqual(n0 + 2);
    const action = page.locator('[data-testid="chat-action"][data-kind="trade"][data-ticker="MSFT"]');
    await expect(action).toBeVisible();
    await expect(action).toHaveAttribute("data-status", "ok");
    await expect(page.getByTestId("position-row-MSFT")).toBeVisible();
    await expect(page.getByTestId("position-qty-MSFT")).toHaveAttribute("data-value", "2");
  });

  test("chat watchlist change shows inline", async ({ page }) => {
    await gotoLive(page);
    await page.getByTestId("chat-input").fill("add PYPL to my watchlist");
    await page.getByTestId("chat-send").click();

    const action = page.locator(
      '[data-testid="chat-action"][data-kind="watchlist"][data-ticker="PYPL"]',
    );
    await expect(action).toBeVisible();
    await expect(action).toHaveAttribute("data-status", "ok");
    await expect(page.getByTestId("watchlist-row-PYPL")).toBeVisible();
  });
});
