import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ apiJson: vi.fn() }));
import { apiJson } from "@/lib/api";
import { Header } from "@/components/Header";
import { resetPortfolioForTests } from "@/lib/portfolio";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";

const mocked = vi.mocked(apiJson);
const fresh = { cash_balance: 10000, total_value: 10000, total_unrealized_pnl: 0, positions: [] };

beforeEach(() => {
  resetPortfolioForTests();
  resetStoreForTests();
  mocked.mockReset();
});

describe("Header values", () => {
  it("shows shimmer before resolve, never $0.00", () => {
    mocked.mockReturnValue(new Promise(() => {}));
    render(<Header />);
    for (const id of ["header-cash", "header-total-value"]) {
      const el = screen.getByTestId(id);
      expect(el.getAttribute("data-loading")).toBe("true");
      expect(el.textContent).not.toContain("$0.00");
    }
  });

  it("shows $10,000.00 for a fresh portfolio", async () => {
    mocked.mockResolvedValue(fresh);
    render(<Header />);
    await waitFor(() =>
      expect(screen.getByTestId("header-cash").textContent).toBe("$10,000.00"),
    );
    expect(screen.getByTestId("header-total-value").textContent).toBe("$10,000.00");
    expect(screen.getByTestId("header-cash").getAttribute("data-loading")).toBe("false");
    expect(screen.getByText("CASH")).toBeInTheDocument();
    expect(screen.getByText("TOTAL VALUE")).toBeInTheDocument();
  });

  it("shows em dash with title on failure", async () => {
    mocked.mockRejectedValue(new Error("x"));
    render(<Header />);
    await waitFor(() => expect(screen.getByTestId("header-cash").textContent).toBe("—"));
    expect(screen.getByTestId("header-total-value").textContent).toBe("—");
    expect(screen.getByTestId("header-cash").getAttribute("title")).toBe(
      "Could not load portfolio",
    );
  });

  it("does not re-render values on unrelated price ticks with no positions", async () => {
    mocked.mockResolvedValue(fresh);
    render(<Header />);
    await waitFor(() =>
      expect(screen.getByTestId("header-total-value").textContent).toBe("$10,000.00"),
    );
    const node = screen.getByTestId("header-total-value");
    act(() => {
      useTerminalStore.setState((s) => ({ prices: { ...s.prices, AAPL: 191 } }));
    });
    expect(screen.getByTestId("header-total-value")).toBe(node);
    expect(node.textContent).toBe("$10,000.00");
  });
});

describe("Data source badge", () => {
  beforeEach(() => {
    mocked.mockReturnValue(new Promise(() => {}));
  });

  it("is hidden until the source is known and for real data", () => {
    render(<Header />);
    expect(screen.queryByTestId("data-source-badge")).toBeNull();
    act(() =>
      useTerminalStore.getState().setDataSource({ source: "massive", simulated: false, reason: null }),
    );
    expect(screen.queryByTestId("data-source-badge")).toBeNull();
  });

  it("labels simulator prices", () => {
    render(<Header />);
    act(() =>
      useTerminalStore.getState().setDataSource({ source: "simulator", simulated: true, reason: null }),
    );
    const b = screen.getByTestId("data-source-badge");
    expect(b.textContent).toMatch(/simulated data/i);
    expect(b.getAttribute("data-fallback")).toBe("false");
  });

  it("explains a fallback from a rejected Massive key", () => {
    render(<Header />);
    act(() =>
      useTerminalStore.getState().setDataSource({
        source: "simulator",
        simulated: true,
        reason: "Massive API key is not entitled to live quotes",
      }),
    );
    const b = screen.getByTestId("data-source-badge");
    expect(b.getAttribute("data-fallback")).toBe("true");
    expect(b.getAttribute("title")).toMatch(/not entitled to live quotes.*simulated prices/);
  });
});
