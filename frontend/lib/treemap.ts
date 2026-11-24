// Squarified treemap layout (Bruls et al.) and the P&L diverging color scale.

export interface Rect {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Item {
  key: string;
  value: number;
}

function worst(row: number[], side: number, scale: number): number {
  // row values already scaled to area units
  let sum = 0;
  let max = -Infinity;
  let min = Infinity;
  for (const a of row) {
    sum += a;
    if (a > max) max = a;
    if (a < min) min = a;
  }
  void scale;
  const s2 = side * side;
  return Math.max((s2 * max) / (sum * sum), (sum * sum) / (s2 * min));
}

export function squarify(items: Item[], W: number, H: number): Rect[] {
  if (!(W > 0) || !(H > 0)) return [];
  const list = items
    .filter((i) => Number.isFinite(i.value) && i.value > 0)
    .sort((a, b) => b.value - a.value);
  if (list.length === 0) return [];
  const total = list.reduce((s, i) => s + i.value, 0);
  const scale = (W * H) / total;
  const areas = list.map((i) => i.value * scale);

  const out: Rect[] = [];
  let x = 0;
  let y = 0;
  let w = W;
  let h = H;
  let i = 0;
  while (i < list.length) {
    const side = Math.min(w, h);
    let end = i + 1;
    let row = [areas[i]];
    while (end < list.length) {
      const next = [...row, areas[end]];
      if (worst(next, side, scale) <= worst(row, side, scale)) {
        row = next;
        end++;
      } else break;
    }
    const rowSum = row.reduce((s, a) => s + a, 0);
    if (w >= h) {
      // column on the left, height h
      const colW = rowSum / h;
      let cy = y;
      row.forEach((a, k) => {
        const rh = a / colW;
        out.push({ key: list[i + k].key, x, y: cy, w: colW, h: rh });
        cy += rh;
      });
      x += colW;
      w -= colW;
    } else {
      const rowH = rowSum / w;
      let cx = x;
      row.forEach((a, k) => {
        const rw = a / rowH;
        out.push({ key: list[i + k].key, x: cx, y, w: rw, h: rowH });
        cx += rw;
      });
      y += rowH;
      h -= rowH;
    }
    i = end;
  }
  return out;
}

const NEUTRAL: [number, number, number] = [58, 65, 82]; // #3a4152
const GAIN: [number, number, number] = [35, 134, 54]; // #238636
const LOSS: [number, number, number] = [218, 54, 51]; // #da3633

export function pnlColor(pct: number | null | undefined): string {
  if (typeof pct !== "number" || !Number.isFinite(pct)) {
    return `rgb(${NEUTRAL[0]},${NEUTRAL[1]},${NEUTRAL[2]})`;
  }
  const t = Math.min(Math.abs(pct), 5) / 5;
  const target = pct >= 0 ? GAIN : LOSS;
  const c = NEUTRAL.map((n, k) => Math.round(n + (target[k] - n) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
