import { describe, expect, it } from "vitest";
import { bucketBySecond, nextBarTime } from "@/lib/chartData";

describe("bucketBySecond", () => {
  it("returns [] for empty history", () => {
    expect(bucketBySecond({ t: [], p: [] })).toEqual([]);
  });
  it("last price per second wins, integer seconds", () => {
    expect(bucketBySecond({ t: [10.1, 10.6, 11.2, 13.9], p: [1, 2, 3, 4] })).toEqual([
      { time: 10, value: 2 },
      { time: 11, value: 3 },
      { time: 13, value: 4 },
    ]);
  });
  it("folds out-of-order points into the latest bucket", () => {
    const out = bucketBySecond({ t: [20.5, 19.9, 21.0], p: [1, 2, 3] });
    expect(out).toEqual([
      { time: 20, value: 2 },
      { time: 21, value: 3 },
    ]);
  });
});

describe("nextBarTime", () => {
  it("is monotonic", () => {
    expect(nextBarTime(null, 100.7)).toBe(100);
    expect(nextBarTime(100, 100.9)).toBe(100);
    expect(nextBarTime(100, 99.2)).toBe(100);
    expect(nextBarTime(100, 102.1)).toBe(102);
  });
});
