import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "@/lib/markdown";

const ALLOWED = new Set(["DIV", "P", "STRONG", "EM", "UL", "OL", "LI", "CODE", "PRE", "BR"]);

function md(input: string) {
  return render(<div data-testid="md">{renderMarkdown(input)}</div>).container;
}
const all = (c: HTMLElement, sel: string) => Array.from(c.querySelectorAll(sel));

describe("renderMarkdown allowed subset", () => {
  it("renders bold and italics with both marker styles", () => {
    const c = md("**Bold** and *it* and _it2_ and __b2__");
    expect(all(c, "p")).toHaveLength(1);
    expect(all(c, "strong").map((e) => e.textContent)).toEqual(["Bold", "b2"]);
    expect(all(c, "em").map((e) => e.textContent)).toEqual(["it", "it2"]);
  });

  it("renders inline code literally", () => {
    const c = md("Use `x < y`");
    expect(all(c, "p code")[0].textContent).toBe("x < y");
  });

  it("renders unordered lists with - and *", () => {
    for (const src of ["- a\n- b", "* a\n* b"]) {
      const c = md(src);
      expect(all(c, "ul")).toHaveLength(1);
      expect(all(c, "ul > li").map((e) => e.textContent)).toEqual(["a", "b"]);
    }
  });

  it("renders ordered lists", () => {
    const c = md("1. a\n2. b");
    expect(all(c, "ol > li")).toHaveLength(2);
  });

  it("keeps blank-line-separated numbered steps in one list (WR-06)", () => {
    const c = md("Plan:\n\n1. Buy 5 NVDA\n\n2. Sell 2 META\n\n\n3. Add PYPL\n\nDone.");
    expect(all(c, "ol")).toHaveLength(1);
    expect(all(c, "ol > li").map((e) => e.textContent)).toEqual([
      "Buy 5 NVDA", "Sell 2 META", "Add PYPL",
    ]);
    expect(all(c, "ol")[0].hasAttribute("start")).toBe(false);
    expect(all(c, "p").map((e) => e.textContent)).toEqual(["Plan:", "Done."]);
  });

  it("keeps the model's starting number when a list is split by prose (WR-06)", () => {
    const c = md("1. a\n\nNote\n\n2. b");
    const ols = all(c, "ol");
    expect(ols).toHaveLength(2);
    expect(ols[1].getAttribute("start")).toBe("2");
    expect(all(c, "ol")[1].textContent).toBe("b");
  });

  it("renders single newlines as br and blank lines as paragraphs", () => {
    const c1 = md("line1\nline2");
    expect(all(c1, "p")).toHaveLength(1);
    expect(all(c1, "p br")).toHaveLength(1);
    const c2 = md("para1\n\npara2");
    expect(all(c2, "p")).toHaveLength(2);
  });

  it("renders fenced code without inline parsing", () => {
    const c = md("```\nconst a = 1;\n```");
    expect(all(c, "pre > code")[0].textContent).toBe("const a = 1;");
    const c2 = md("```\n**not bold**\n```");
    expect(all(c2, "strong")).toHaveLength(0);
    expect(all(c2, "pre > code")[0].textContent).toBe("**not bold**");
  });

  it("renders mixed paragraph and list with strong", () => {
    const c = md("Summary:\n- **NVDA** up 2%\n- cash `$500`");
    expect(all(c, "p")).toHaveLength(1);
    const lis = all(c, "ul > li");
    expect(lis).toHaveLength(2);
    expect(lis[0].querySelector("strong")?.textContent).toBe("NVDA");
    expect(lis[1].querySelector("code")?.textContent).toBe("$500");
  });
});

describe("renderMarkdown sanitization", () => {
  it("degrades headings to paragraphs", () => {
    for (const src of ["# Title", "### Title"]) {
      const c = md(src);
      expect(all(c, "h1,h2,h3,h4,h5,h6")).toHaveLength(0);
      expect(all(c, "p")[0].textContent).toBe("Title");
    }
  });

  it("never renders javascript: links", () => {
    const c = md("[click](javascript:alert(1))");
    expect(all(c, "a")).toHaveLength(0);
    expect(c.textContent).toContain("click");
    expect(c.innerHTML).not.toContain("javascript:");
  });

  it("renders images as alt text only", () => {
    const c = md("![alt](http://x/y.png)");
    expect(all(c, "img")).toHaveLength(0);
    expect(c.textContent).toContain("alt");
    expect(c.innerHTML).not.toContain("http://x");
  });

  it("escapes raw script tags", () => {
    const c = md("<script>alert(1)</script>");
    expect(all(c, "script")).toHaveLength(0);
    expect(c.textContent).toContain("<script>alert(1)</script>");
  });

  it("escapes img onerror payloads", () => {
    const c = md("<img src=x onerror=alert(1)>");
    expect(all(c, "img")).toHaveLength(0);
    expect(c.querySelector("[onerror]")).toBeNull();
    expect(c.textContent).toContain("<img src=x onerror=alert(1)>");
  });

  it("shows tables and blockquotes as literal text", () => {
    const t = md("| a | b |\n|---|---|");
    expect(all(t, "table")).toHaveLength(0);
    expect(t.textContent).toContain("| a | b |");
    const q = md("> quote");
    expect(all(q, "blockquote")).toHaveLength(0);
    expect(q.textContent).toContain("> quote");
  });

  it("handles unclosed markers as literal text", () => {
    expect(md("**bold").textContent).toContain("**bold");
    expect(md("`code").textContent).toContain("`code");
  });

  it("handles a 5000-character token", () => {
    const c = md("a".repeat(5000));
    expect(c.textContent).toHaveLength(5000);
    expect(() => md("*".repeat(5000))).not.toThrow();
    expect(() => md("`_*".repeat(2000))).not.toThrow();
  });

  it("emits only allowed tags across adversarial mixed input", () => {
    const src = [
      "# H", "[x](javascript:alert(1))", "![a](http://u)", "<script>1</script>",
      "<img src=x onerror=alert(1)>", "| a |\n|---|", "> q", "**b** *i* `c`",
      "- l1", "1. n1", "```\ncode\n```",
    ].join("\n");
    const c = md(src);
    for (const el of Array.from(c.querySelectorAll("*"))) {
      expect(ALLOWED.has(el.tagName)).toBe(true);
    }
    expect(c.innerHTML).not.toContain("javascript:");
  });
});
