import { render, screen } from "@testing-library/react";
import { PortfolioPanels } from "@/components/PortfolioPanels";

describe("PortfolioPanels", () => {
  it("renders the three panels with genuine empty states", () => {
    render(<PortfolioPanels />);
    for (const id of ["positions-panel", "heatmap-panel", "pnl-panel"]) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
    expect(screen.getByText("No positions yet")).toBeInTheDocument();
    expect(screen.getByText("Nothing to map yet")).toBeInTheDocument();
    expect(screen.getByText("No history yet")).toBeInTheDocument();
  });

  it("shows the six POSITIONS column labels", () => {
    render(<PortfolioPanels />);
    for (const label of ["TICKER", "QTY", "AVG COST", "LAST", "P&L", "CHG %"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });
});
