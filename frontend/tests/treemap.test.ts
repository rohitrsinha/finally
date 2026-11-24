import { describe, expect, it } from "vitest";
import { pnlColor, squarify } from "@/lib/treemap";

describe("squarify", () => {
  it("returns [] for empty or degenerate input", () => {
    expect(squarify([], 100, 100)).toEqual([]);
    expect(squarify([{ key: "A", value: 1 }], 0, 100)).toEqual([]);
    expect(squarify([{ key: "A", value: 1 }], 100, -1)).toEqual([]);
  });

  it("filters non-positive values", () => {
    expect(squarify([{ key: "A", value: 0 }, { key: "B", value: -3 }], 100, 100)).toEqual([]);
  });

  it("one item fills the container", () => {
    expect(squarify([{ key: "A", value: 5 }], 300, 200)).toEqual([
      { key: "A", x: 0, y: 0, w: 300, h: 200 },
    ]);
  });

  it("five items: areas proportional, inside, non-overlapping", () => {
    const items = [50, 30, 10, 6, 4].map((value, i) => ({ key: `K${i}`, value }));
    const W = 400;
    const H = 250;
    const rects = squarify(items, W, H);
    expect(rects).toHaveLength(5);
    const area = rects.reduce((s, r) => s + r.w * r.h, 0);
    expect(Math.abs(area - W * H)).toBeLessThan(1e-6);
    const total = 100;
    for (const r of rects) {
      const v = items.find((i) => i.key === r.key)!.value;
      expect(Math.abs(r.w * r.h - (v / total) * W * H)).toBeLessThan(1e-6);
      expect(r.x).toBeGreaterThanOrEqual(-1e-9);
      expect(r.y).toBeGreaterThanOrEqual(-1e-9);
      expect(r.x + r.w).toBeLessThanOrEqual(W + 1e-9);
      expect(r.y + r.h).toBeLessThanOrEqual(H + 1e-9);
    }
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(ox > 1e-9 && oy > 1e-9).toBe(false);
      }
    }
  });
});

describe("pnlColor", () => {
  it("neutral at zero and for non-finite", () => {
    expect(pnlColor(0)).toBe("rgb(58,65,82)");
    expect(pnlColor(NaN)).toBe("rgb(58,65,82)");
    expect(pnlColor(null)).toBe("rgb(58,65,82)");
    expect(pnlColor(undefined)).toBe("rgb(58,65,82)");
  });
  it("saturates and clamps at +-5", () => {
    expect(pnlColor(5)).toBe("rgb(35,134,54)");
    expect(pnlColor(20)).toBe("rgb(35,134,54)");
    expect(pnlColor(-5)).toBe("rgb(218,54,51)");
    expect(pnlColor(-20)).toBe("rgb(218,54,51)");
  });
  it("midpoint at 2.5", () => {
    expect(pnlColor(2.5)).toBe(
      `rgb(${Math.round((58 + 35) / 2)},${Math.round((65 + 134) / 2)},${Math.round((82 + 54) / 2)})`,
    );
  });
});
