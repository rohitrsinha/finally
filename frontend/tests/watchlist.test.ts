import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ fetchWatchlist: vi.fn() }));
import { fetchWatchlist } from "@/lib/api";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";
import { loadWatchlist } from "@/lib/watchlist";

beforeEach(() => {
  resetStoreForTests();
  vi.mocked(fetchWatchlist).mockReset();
});

describe("loadWatchlist", () => {
  it("sets the watchlist on success", async () => {
    vi.mocked(fetchWatchlist).mockResolvedValue([{ ticker: "AAPL" }, { ticker: "MSFT" }] as never);
    await loadWatchlist();
    expect(useTerminalStore.getState().watchlist).toEqual(["AAPL", "MSFT"]);
    expect(useTerminalStore.getState().watchlistError).toBe(false);
  });
  it("resolves and flags error on failure", async () => {
    vi.mocked(fetchWatchlist).mockRejectedValue(new Error("boom"));
    await expect(loadWatchlist()).resolves.toBeUndefined();
    expect(useTerminalStore.getState().watchlistError).toBe(true);
  });
});
