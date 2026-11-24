import { normalizeTicker } from "@/lib/ticker";

describe("normalizeTicker", () => {
  const valid: [string, string][] = [
    ["AAPL", "AAPL"],
    ["brk.b", "BRK.B"],
    ["BF-B", "BF-B"],
    [" tsla ", "TSLA"],
    ["V", "V"],
    ["A1", "A1"],
  ];
  it.each(valid)("accepts %j", (raw, expected) => {
    expect(normalizeTicker(raw)).toBe(expected);
  });

  const invalid = ["", "   ", "1AB", "A..B", "AAAAAAAAAAA", "A B", "-A", "A-", "BRK.B.C", "$AAPL"];
  it.each(invalid)("rejects %j", (raw) => {
    expect(normalizeTicker(raw)).toBeNull();
  });
});
