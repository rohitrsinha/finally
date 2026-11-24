import { fmtPct, fmtPrice, fmtSignedPrice, fmtUsd, signOf } from "@/lib/format";

describe("fmtPrice", () => {
  it("formats with separators and 2dp", () => {
    expect(fmtPrice(1234.5)).toBe("1,234.50");
    expect(fmtPrice(190)).toBe("190.00");
  });
  it("renders unknown as em dash", () => {
    for (const v of [null, undefined, NaN, Infinity]) expect(fmtPrice(v)).toBe("—");
  });
});

describe("fmtUsd", () => {
  it("formats currency", () => {
    expect(fmtUsd(10000)).toBe("$10,000.00");
  });
  it("never returns $0.00 for unknown", () => {
    expect(fmtUsd(null)).toBe("—");
    expect(fmtUsd(NaN)).toBe("—");
  });
});

describe("fmtPct", () => {
  it("signs values", () => {
    expect(fmtPct(1.234)).toBe("+1.23%");
    expect(fmtPct(-0.456)).toBe("-0.46%");
  });
  it("zero and rounded zero are unsigned", () => {
    expect(fmtPct(0)).toBe("0.00%");
    expect(fmtPct(-0.004)).toBe("0.00%");
  });
  it("unknown is em dash", () => {
    expect(fmtPct(null)).toBe("—");
  });
});

describe("fmtSignedPrice", () => {
  it("signs values", () => {
    expect(fmtSignedPrice(1.5)).toBe("+1.50");
    expect(fmtSignedPrice(-2)).toBe("-2.00");
    expect(fmtSignedPrice(0.001)).toBe("0.00");
    expect(fmtSignedPrice(null)).toBe("—");
  });
});

describe("signOf", () => {
  it("classifies", () => {
    expect(signOf(1.2)).toBe("up");
    expect(signOf(-0.3)).toBe("down");
    expect(signOf(0)).toBe("flat");
    expect(signOf(-0.004)).toBe("flat");
    expect(signOf(null)).toBe("flat");
  });
});
