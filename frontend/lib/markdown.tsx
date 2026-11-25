import { createElement, type ReactNode } from "react";

/**
 * Allowed-subset markdown renderer for assistant messages (03-UI-SPEC, D-07).
 *
 * Output elements are exhaustive: p, strong, em, ul, ol, li, code, pre, br.
 * Everything else (HTML, links, images, headings, tables, blockquotes) is
 * degraded to inert text. Only React elements and strings are produced, so
 * React escapes all text; no URL or attribute from the input reaches the DOM.
 */

const CODE_CLASS = "font-mono text-[13px] bg-page border border-line rounded px-1";
const PRE_CLASS =
  "font-mono text-[13px] bg-page border border-line rounded p-2 overflow-x-auto m-0";
const MAX_DEPTH = 3;

const isAlnum = (ch: string | undefined) => ch !== undefined && /[A-Za-z0-9]/.test(ch);
const isSpace = (ch: string | undefined) => ch !== undefined && /\s/.test(ch);

/** Find the closing marker for an emphasis run; null when absent or invalid. */
function findClose(text: string, from: number, marker: string): number | null {
  let j = text.indexOf(marker, from);
  while (j !== -1) {
    const content = text.slice(from, j);
    const after = text[j + marker.length];
    const single = marker.length === 1;
    const adjacentSame = single && (after === marker || text[j - 1] === marker);
    const intraword = marker[0] === "_" && isAlnum(after);
    if (content.length > 0 && !isSpace(content[0]) && !isSpace(content[content.length - 1])
      && !adjacentSame && !intraword) {
      return j;
    }
    j = text.indexOf(marker, j + 1);
  }
  return null;
}

function parseInline(text: string, depth = 0): ReactNode[] {
  const out: ReactNode[] = [];
  let buf = "";
  let key = 0;
  const flush = () => {
    if (buf) {
      out.push(buf);
      buf = "";
    }
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push(createElement("code", { key: key++, className: CODE_CLASS }, text.slice(i + 1, end)));
        i = end + 1;
        continue;
      }
    }

    if (ch === "!" || ch === "[") {
      const start = ch === "!" && text[i + 1] === "[" ? i + 1 : ch === "[" ? i : -1;
      if (start !== -1) {
        const close = text.indexOf("](", start + 1);
        const paren = close === -1 ? -1 : text.indexOf(")", close + 2);
        if (close !== -1 && paren !== -1) {
          // Label/alt text only; the URL is dropped and never rendered.
          buf += text.slice(start + 1, close);
          i = paren + 1;
          continue;
        }
      }
    }

    if ((ch === "*" || ch === "_") && depth < MAX_DEPTH) {
      const prev = text[i - 1];
      const canOpen = ch === "*" || !isAlnum(prev);
      if (canOpen) {
        const double = text[i + 1] === ch;
        const marker = double ? ch + ch : ch;
        const from = i + marker.length;
        const end = findClose(text, from, marker);
        if (end !== null) {
          flush();
          out.push(
            createElement(
              double ? "strong" : "em",
              { key: key++ },
              ...parseInline(text.slice(from, end), depth + 1),
            ),
          );
          i = end + marker.length;
          continue;
        }
      }
    }

    buf += ch;
    i++;
  }
  flush();
  return out;
}

function paragraph(lines: string[], key: number): ReactNode {
  const children: ReactNode[] = [];
  lines.forEach((line, idx) => {
    if (idx > 0) children.push(createElement("br", { key: `br${idx}` }));
    const stripped = line.replace(/^\s{0,3}#{1,6}\s+/, "");
    children.push(...parseInline(stripped));
  });
  return createElement("p", { key, className: "m-0" }, ...children);
}

const UL_RE = /^\s{0,3}[-*]\s+(.*)$/;
const OL_RE = /^\s{0,3}\d+\.\s+(.*)$/;

/** Render the allowed markdown subset to React nodes (one keyed node per block). */
export function renderMarkdown(text: string): ReactNode[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushPara = () => {
    if (para.length) blocks.push(paragraph(para, blocks.length));
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item, k) =>
      createElement("li", { key: k, className: "m-0" }, ...parseInline(item)),
    );
    blocks.push(
      createElement(
        list.ordered ? "ol" : "ul",
        {
          key: blocks.length,
          className: `m-0 pl-4 ${list.ordered ? "list-decimal" : "list-disc"}`,
        },
        ...items,
      ),
    );
    list = null;
  };

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];

    if (line.trimStart().startsWith("```")) {
      flushPara();
      flushList();
      const code: string[] = [];
      n++;
      while (n < lines.length && !lines[n].trimStart().startsWith("```")) {
        code.push(lines[n]);
        n++;
      }
      blocks.push(
        createElement(
          "pre",
          { key: blocks.length, className: PRE_CLASS },
          createElement("code", null, code.join("\n")),
        ),
      );
      continue;
    }

    if (line.trim() === "") {
      flushPara();
      flushList();
      continue;
    }

    const ul = UL_RE.exec(line);
    const ol = ul ? null : OL_RE.exec(line);
    const m = ul ?? ol;
    if (m) {
      flushPara();
      const ordered = !ul;
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push(m[1]);
      continue;
    }

    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return blocks;
}
