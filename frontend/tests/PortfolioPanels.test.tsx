import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ apiJson: vi.fn() }));
vi.mock("lightweight-charts", () => ({
  createChart: vi.fn(() => ({
    addSeries: vi.fn(() => ({ setData: vi.fn(), createPriceLine: vi.fn(), removePriceLine: vi.fn() })),
    remove: vi.fn(),
    timeScale: vi.fn(() => ({ fitContent: vi.fn() })),
  })),
  AreaSeries: "AreaSeries",
  LineSeries: "LineSeries",
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
  LineStyle: { Dashed: 2, Dotted: 1 },
}));
import { apiJson } from "@/lib/api";
import { PortfolioPanels } from "@/components/PortfolioPanels";
import { resetHistoryForTests } from "@/lib/history";
import { resetPortfolioForTests } from "@/lib/portfolio";

const mocked = vi.mocked(apiJson);
const fresh = { cash_balance: 10000, total_value: 10000, total_unrealized_pnl: 0, positions: [] };
const emptyHistory = { baseline: 10000, snapshots: [] };

function byPath(portfolio: unknown, history: unknown) {
  mocked.mockImplementation(async (path: string) => {
    const v = path === "/api/portfolio/history" ? history : portfolio;
    if (v instanceof Error) throw v;
    return v as never;
  });
}

beforeEach(() => {
  resetPortfolioForTests();
  resetHistoryForTests();
  mocked.mockReset();
});

describe("PortfolioPanels", () => {
  it("shows shimmer, not empty copy, before the portfolio resolves", () => {
    mocked.mockReturnValue(new Promise(() => {}));
    render(<PortfolioPanels />);
    expect(screen.getAllByTestId("panel-loading").length).toBe(3);
    expect(screen.queryByText("No positions yet")).toBeNull();
  });

  it("shows genuine empty states after load", async () => {
    byPath(fresh, emptyHistory);
    render(<PortfolioPanels />);
    await waitFor(() => expect(screen.getByText("No positions yet")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText("No history yet")).toBeInTheDocument());
    for (const id of ["positions-panel", "heatmap-panel", "pnl-panel"]) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
    expect(screen.getByText("Nothing to map yet")).toBeInTheDocument();
  });

  it("shows an error on failure", async () => {
    byPath(new Error("x"), new Error("y"));
    render(<PortfolioPanels />);
    await waitFor(() => expect(screen.getAllByText("Couldn't load portfolio").length).toBe(2));
    await waitFor(() => expect(screen.getAllByText("Couldn't load history").length).toBe(1));
  });

  it("shows the six POSITIONS column labels", () => {
    mocked.mockReturnValue(new Promise(() => {}));
    render(<PortfolioPanels />);
    for (const label of ["TICKER", "QTY", "AVG COST", "LAST", "P&L", "CHG %"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });
});
