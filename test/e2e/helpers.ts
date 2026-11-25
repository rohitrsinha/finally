import { expect, type Locator, type Page } from "@playwright/test";

export const DEFAULT_TICKERS: readonly string[] = [
  "AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX",
];

/** Read a USD-formatted element (e.g. "$10,000.00") as a number once loaded. */
export async function readUsd(locator: Locator): Promise<number> {
  await expect(locator).not.toHaveAttribute("data-loading", "true");
  const text = (await locator.textContent()) ?? "";
  return Number(text.replace(/[$,]/g, ""));
}

/** Open the app and wait for the SSE connection to report live. */
export async function gotoLive(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByTestId("connection-indicator")).toHaveAttribute("data-status", "live", {
    timeout: 20_000,
  });
}
