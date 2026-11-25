import { readFileSync } from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  fetchChatHistory: vi.fn().mockResolvedValue([]),
  sendChat: vi.fn(),
}));
vi.mock("@/lib/portfolio", () => ({ noteFills: vi.fn(), refreshPortfolio: vi.fn() }));
vi.mock("@/lib/watchlist", () => ({ loadWatchlist: vi.fn() }));
vi.mock("@/lib/stream", () => ({ ensureStream: vi.fn() }));
vi.mock("@/components/Header", () => ({ Header: () => <div data-testid="stub-header" /> }));
vi.mock("@/components/WatchlistPanel", () => ({
  WatchlistPanel: () => <div data-testid="stub-watch" />,
}));
vi.mock("@/components/ChartPanel", () => ({ ChartPanel: () => <div data-testid="stub-chart" /> }));
vi.mock("@/components/TradeBar", () => ({ TradeBar: () => <div data-testid="stub-trade" /> }));
vi.mock("@/components/PortfolioPanels", () => ({
  PortfolioPanels: () => <div data-testid="stub-portfolio" />,
}));

import Page from "@/app/page";
import { resetChatForTests } from "@/lib/chat";

const css = readFileSync(path.resolve(process.cwd(), "app/globals.css"), "utf8");

describe("terminal grid CSS contract", () => {
  it("has no bare fr track outside minmax(0, <n>fr)", () => {
    const values = [...css.matchAll(/grid-template-columns:\s*([^;]+);/g)].map((m) => m[1]);
    expect(values.length).toBeGreaterThan(0);
    for (const v of values) {
      const stripped = v.replace(/minmax\(0,\s*[\d.]+fr\)/g, "");
      expect(stripped, v).not.toMatch(/\d*\.?\d+fr\b/);
    }
  });

  it.each(["watch", "chart", "trade", "portfolio", "chat"])(
    "area-%s has min-width: 0",
    (area) => {
      const m = css.match(new RegExp(`\\.terminal-grid > \\.area-${area} \\{([^}]*)\\}`));
      expect(m, area).not.toBeNull();
      expect(m![1]).toContain("min-width: 0");
    },
  );

  it("keeps the UI-SPEC column widths with shrinkable center track", () => {
    expect(css).toMatch(/\[data-chat="open"\] \{\s*grid-template-columns: 360px minmax\(0, 1fr\) 340px;/);
    expect(css).toMatch(/\[data-chat="open"\] \{\s*grid-template-columns: 360px minmax\(0, 1fr\) 360px;/);
    expect(css).toContain("320px minmax(0, 1fr) 32px");
  });
});

function mockWide(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

describe("Page collapse/expand reflow", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetChatForTests();
    mockWide(true);
  });

  it("returns to the initial open grid state after collapse -> expand", async () => {
    let container!: HTMLElement;
    await act(async () => {
      container = render(<Page />).container;
    });
    const main = container.querySelector("main.terminal-grid") as HTMLElement;
    expect(main).toHaveAttribute("data-chat", "open");
    const initialClass = main.className;

    await act(async () => {
      fireEvent.click(screen.getByTestId("chat-collapse"));
    });
    expect(main).toHaveAttribute("data-chat", "collapsed");
    expect(screen.getByTestId("chat-area")).toContainElement(screen.getByTestId("chat-rail"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("chat-rail"));
    });
    expect(main).toHaveAttribute("data-chat", "open");
    expect(main.className).toBe(initialClass);
    const area = screen.getByTestId("chat-area");
    expect(area.querySelectorAll('[data-testid="chat-panel"]')).toHaveLength(1);
    expect(screen.getByTestId("chat-panel")).toHaveAttribute("data-mode", "docked");
    expect(screen.queryByTestId("chat-rail")).toBeNull();
  });
});
