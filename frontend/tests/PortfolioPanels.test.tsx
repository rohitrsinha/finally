import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ apiJson: vi.fn() }));
import { apiJson } from "@/lib/api";
import { PortfolioPanels } from "@/components/PortfolioPanels";
import { resetPortfolioForTests } from "@/lib/portfolio";

const mocked = vi.mocked(apiJson);
const fresh = { cash_balance: 10000, total_value: 10000, total_unrealized_pnl: 0, positions: [] };

beforeEach(() => {
  resetPortfolioForTests();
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
    mocked.mockResolvedValue(fresh);
    render(<PortfolioPanels />);
    await waitFor(() => expect(screen.getByText("No positions yet")).toBeInTheDocument());
    for (const id of ["positions-panel", "heatmap-panel", "pnl-panel"]) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
    expect(screen.getByText("Nothing to map yet")).toBeInTheDocument();
    expect(screen.getByText("No history yet")).toBeInTheDocument();
  });

  it("shows an error on failure", async () => {
    mocked.mockRejectedValue(new Error("x"));
    render(<PortfolioPanels />);
    await waitFor(() => expect(screen.getAllByText("Couldn't load portfolio").length).toBe(3));
  });

  it("shows the six POSITIONS column labels", () => {
    mocked.mockReturnValue(new Promise(() => {}));
    render(<PortfolioPanels />);
    for (const label of ["TICKER", "QTY", "AVG COST", "LAST", "P&L", "CHG %"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });
});
