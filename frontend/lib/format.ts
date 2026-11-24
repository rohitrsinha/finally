// Number formatting per D-06. Unknown / non-finite values render as an em dash,
// never "NaN" or "$0.00". A value that rounds to zero is unsigned and "flat".

export const EM_DASH = "—";

const priceFmt = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const usdFmt = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r; // normalise -0
}

function isNum(n: number | null | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

export function fmtPrice(n?: number | null): string {
  return isNum(n) ? priceFmt.format(round2(n)) : EM_DASH;
}

export function fmtUsd(n?: number | null): string {
  return isNum(n) ? usdFmt.format(round2(n)) : EM_DASH;
}

export function fmtPct(n?: number | null): string {
  if (!isNum(n)) return EM_DASH;
  const r = round2(n);
  if (r === 0) return "0.00%";
  return `${r > 0 ? "+" : "-"}${priceFmt.format(Math.abs(r))}%`;
}

export function fmtSignedPrice(n?: number | null): string {
  if (!isNum(n)) return EM_DASH;
  const r = round2(n);
  if (r === 0) return "0.00";
  return `${r > 0 ? "+" : "-"}${priceFmt.format(Math.abs(r))}`;
}

const qtyFmt = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 4,
});

export function fmtQty(n?: number | null): string {
  return isNum(n) ? qtyFmt.format(n) : EM_DASH;
}

export function fmtSignedUsd(n?: number | null): string {
  if (!isNum(n)) return EM_DASH;
  const r = round2(n);
  if (r === 0) return "$0.00";
  return `${r > 0 ? "+" : "-"}${fmtUsd(Math.abs(r))}`;
}

export function signOf(n?: number | null): "up" | "down" | "flat" {
  if (!isNum(n)) return "flat";
  const r = round2(n);
  return r > 0 ? "up" : r < 0 ? "down" : "flat";
}
