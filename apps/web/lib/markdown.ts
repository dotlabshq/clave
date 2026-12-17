// A small Markdown → HTML renderer for the docs (no dependency). The same Markdown is served raw in
// llms-full.txt, so the docs have one source. Supports what the docs use: headings (with ids), paragraphs,
// lists, fenced code, tables, blockquotes, rules, and inline code, bold, links. Everything is escaped.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const slugify = (s: string) =>
  s.toLowerCase().replace(/`/g, "").replace(/[^a-z0-9_ -]/g, "").trim().replace(/\s+/g, "-");

function inline(s: string): string {
  // Links first (their text may hold code), then code spans, then bold in the plain parts.
  return s
    .split(/(\[[^\]]+\]\([^)\s]+\))/g)
    .map((part) => {
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
      if (link) return `<a href="${esc(link[2]!)}">${spans(link[1]!)}</a>`;
      return spans(part);
    })
    .join("");
}

function spans(s: string): string {
  return s
    .split(/(`[^`]+`)/g)
    .map((p) => (p.startsWith("`") && p.endsWith("`") && p.length > 1 ? `<code>${esc(p.slice(1, -1))}</code>` : esc(p).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")))
    .join("");
}

export type Heading = { level: number; text: string; id: string };

export function render(md: string): { html: string; headings: Heading[] } {
  const lines = md.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  const headings: Heading[] = [];
  let i = 0;
  const para: string[] = [];
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para.length = 0; } };

  while (i < lines.length) {
    const line = lines[i]!;
    const fence = /^```(\w*)/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i]!.startsWith("```"); i++) body.push(lines[i]!);
      i++;
      out.push(`<div class="code"><div class="code-h"><span>${esc(fence[1] || "text")}</span></div><pre><code>${esc(body.join("\n"))}</code></pre></div>`);
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      const level = h[1]!.length, text = h[2]!.trim(), id = slugify(text);
      headings.push({ level, text, id });
      out.push(`<h${level} id="${id}"><a class="anchor" href="#${id}">${inline(text)}</a></h${level}>`);
      i++;
      continue;
    }
    if (/^\s*$/.test(line)) { flush(); i++; continue; }
    if (/^---+\s*$/.test(line)) { flush(); out.push("<hr />"); i++; continue; }
    if (line.startsWith("|")) {
      flush();
      const rows: string[][] = [];
      for (; i < lines.length && lines[i]!.startsWith("|"); i++) {
        const cells = lines[i]!.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
        if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
        rows.push(cells);
      }
      const [head, ...body] = rows;
      out.push(`<div class="table-wrap"><table><thead><tr>${head!.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      continue;
    }
    if (line.startsWith(">")) {
      flush();
      const q: string[] = [];
      for (; i < lines.length && lines[i]!.startsWith(">"); i++) q.push(lines[i]!.replace(/^>\s?/, ""));
      out.push(`<blockquote>${render(q.join("\n")).html}</blockquote>`);
      continue;
    }
    const li = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2]!);
      const items: string[] = [];
      for (; i < lines.length; i++) {
        const m = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(lines[i]!);
        if (m) items.push(m[3]!);
        else if (/^\s{2,}\S/.test(lines[i]!) && items.length) items[items.length - 1] += ` ${lines[i]!.trim()}`;
        else break;
      }
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${tag}>`);
      continue;
    }
    para.push(line.trim());
    i++;
  }
  flush();
  return { html: out.join("\n"), headings };
}
