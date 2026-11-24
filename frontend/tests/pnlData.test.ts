import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ apiJson: vi.fn() }));
import { apiJson } from "@/lib/api";
import { loadHistory, resetHistoryForTests, useHistoryStore } from "@/lib/history";
import { liveTail, toChartPoints } from "@/lib/pnlData";
import type { ChartPoint } from "@/lib/chartData";

const mocked = vi.mocked(apiJson);

describe("pnlData", () => {
  it("toChartPoints buckets to ascending seconds, last wins", () => {
    expect(
      toChartPoints([
        { time: 100.2, total_value: 1 },
        { time: 100.9, total_value: 2 },
        { time: 101.5, total_value: 3 },
      ]),
    ).toEqual([
      { time: 100, value: 2 },
      { time: 101, value: 3 },
    ]);
  });

  it("liveTail extends from the last point and never goes backwards", () => {
    const last = { time: 101, value: 3 } as ChartPoint;
    expect(liveTail(last, 101.4, 3.5)).toEqual([last, { time: 102, value: 3.5 }]);
    expect(liveTail(last, 500, 3.5)[1].time).toBe(500);
    expect(liveTail(null, 500, 3.5)).toEqual([]);
    expect(liveTail(last, 500, NaN)).toEqual([]);
  });
});

describe("history store", () => {
  beforeEach(() => {
    resetHistoryForTests();
    mocked.mockReset();
  });

  it("loads history", async () => {
    const h = { baseline: 10000, snapshots: [{ time: 1, total_value: 10000 }] };
    mocked.mockResolvedValue(h);
    await loadHistory();
    expect(useHistoryStore.getState()).toMatchObject({ history: h, error: false });
  });

  it("keeps previous history on failure", async () => {
    const h = { baseline: 10000, snapshots: [] };
    mocked.mockResolvedValueOnce(h);
    await loadHistory();
    mocked.mockRejectedValueOnce(new Error("x"));
    await loadHistory();
    expect(useHistoryStore.getState()).toMatchObject({ history: h, error: true });
  });

  it("ignores an older response resolving after a newer one", async () => {
    let resolveOld!: (v: unknown) => void;
    mocked.mockReturnValueOnce(new Promise((r) => (resolveOld = r)));
    const old = loadHistory();
    const newer = { baseline: 10000, snapshots: [{ time: 2, total_value: 2 }] };
    mocked.mockResolvedValueOnce(newer);
    await loadHistory();
    resolveOld({ baseline: 10000, snapshots: [] });
    await old;
    expect(useHistoryStore.getState().history).toEqual(newer);
  });
});
