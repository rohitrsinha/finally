import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// jsdom lacks the Web Animations API; stub it so flash effects can be exercised.
if (typeof HTMLElement !== "undefined" && !HTMLElement.prototype.animate) {
  HTMLElement.prototype.animate = vi.fn(() => ({
    cancel: vi.fn(),
    finished: Promise.resolve(),
  })) as unknown as HTMLElement["animate"];
}

// jsdom lacks matchMedia.
if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}
