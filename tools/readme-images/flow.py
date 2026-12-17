# python3 tools/readme-images/flow.py docs/images  →  flow-light.svg, flow-dark.svg
# README akış diyagramı: agent ↔ clave ↔ kişi. İki tema, aynı geometri; GitHub'ın ~900px sütununa göre.
import sys
THEMES = {
  "light": dict(bg="#f4f2ea", surface="#ffffff", fg="#141412", muted="#6b6a62", line="#d9d4c4", lane="#ece8dc",
                accent="#b8501f", accent_soft="#f8e6da", warn="#a86a00", warn_soft="#f7ecd3", ok="#2f7a3a", ok_soft="#e4f0df"),
  "dark":  dict(bg="#0b0b0b", surface="#141412", fg="#eceae0", muted="#9a9a92", line="#34342f", lane="#111110",
                accent="#f08c5a", accent_soft="#2b1d16", warn="#ffb000", warn_soft="#2d220b", ok="#8fcb8a", ok_soft="#1d261d"),
}
SANS = "'Space Grotesk', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
W, H = 1040, 452
X0, STEP, BW, BH = 30, 142, 136, 62
LANES = {"agent": (48, 124), "clave": (184, 76), "person": (272, 124)}   # y, yükseklik
LABELS = {"agent": "AGENT  ·  Claude Code, Codex, any MCP client", "clave": "CLAVE  ·  the item’s state",
          "person": "PERSON  ·  in the clave inbox"}
DASH = ' stroke-dasharray="4 4"'
def cx(i): return X0 + i * STEP
def esc(s): return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

def svg(t):
  o = []; a = o.append
  a(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" '
    f'aria-label="An agent starts a session, claims an item and reports progress. Before a risky step it asks a person, '
    f'who approves in clave. The agent adds evidence and finishes; the person reviews.">')
  for mid, col in (("arr", t["muted"]), ("arrA", t["accent"])):
    a(f'<defs><marker id="{mid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">'
      f'<path d="M0,0 L10,5 L0,10 z" fill="{col}"/></marker></defs>')
  a(f'<rect width="{W}" height="{H}" fill="{t["bg"]}"/>')
  a(f'<text x="16" y="30" font-family="{SANS}" font-size="15" font-weight="600" fill="{t["fg"]}">How work moves through clave</text>')
  for k, (y, h) in LANES.items():
    a(f'<rect x="16" y="{y}" width="{W-32}" height="{h}" fill="{t["lane"]}" stroke="{t["line"]}"/>')
    a(f'<text x="{X0}" y="{y+20}" font-family="{MONO}" font-size="11" letter-spacing=".05em" fill="{t["muted"]}">{esc(LABELS[k])}</text>')

  def box(i, lane, title, sub, accent=False):
    y0, h = LANES[lane]
    x, y = cx(i), y0 + 36 + (h - 36 - BH) / 2
    a(f'<rect x="{x}" y="{y}" width="{BW}" height="{BH}" fill="{t["accent_soft"] if accent else t["surface"]}" '
      f'stroke="{t["accent"] if accent else t["line"]}" stroke-width="{1.5 if accent else 1}"/>')
    mono = lane == "agent"
    a(f'<text x="{x+10}" y="{y+23}" font-family="{MONO if mono else SANS}" font-size="{12 if mono else 14.5}" '
      f'font-weight="{500 if mono else 600}" fill="{t["fg"]}">{esc(title)}</text>')
    for j, ln in enumerate(sub):
      a(f'<text x="{x+10}" y="{y+41+j*14}" font-family="{SANS}" font-size="11.5" fill="{t["muted"]}">{esc(ln)}</text>')
    return y

  def pill(xc, text, kind):
    y0, h = LANES["clave"]
    fg, bg = {"ok": (t["ok"], t["ok_soft"]), "warn": (t["warn"], t["warn_soft"]), "accent": (t["accent"], t["accent_soft"]),
              "muted": (t["muted"], t["surface"])}[kind]
    w = 18 + len(text) * 6.9
    x, y = xc - w / 2, y0 + 30
    a(f'<rect x="{x:.1f}" y="{y}" width="{w:.1f}" height="24" rx="12" fill="{bg}" stroke="{fg}"/>')
    a(f'<text x="{xc:.1f}" y="{y+16.5}" text-anchor="middle" font-family="{MONO}" font-size="11.5" fill="{fg}">{esc(text)}</text>')

  def arrow(x1, y1, x2, y2, accent=False, dash=False):
    a(f'<path d="M{x1:.1f},{y1:.1f} L{x2:.1f},{y2:.1f}" stroke="{t["accent"] if accent else t["muted"]}" stroke-width="1.5" fill="none"'
      f'{DASH if dash else ""} marker-end="url(#{"arrA" if accent else "arr"})"/>')

  agent = [(0, "session_start", ["brief, memory,", "my open items"]),
           (1, "claim_item", ["one item, on a", "lease"]),
           (2, "report_progress", ["plan first, then", "every step"]),
           (3, "request_approval", ["prod, publish, delete:", "never without a yes"]),
           (5, "add_evidence", ["commit, PR, test,", "then finish_item"])]
  ay = 0
  for i, ti, sub in agent:
    ay = box(i, "agent", ti, sub, accent=(ti == "request_approval"))
  py = box(4, "person", "Approve", ["sees plan, risks", "and files; one click"], accent=True)
  box(6, "person", "Review", ["accept, or send it", "back with a note"])
  mid = ay + BH / 2
  for i in (0, 1, 2):
    arrow(cx(i) + BW + 1, mid, cx(i + 1) - 3, mid)
  arrow(cx(3) + BW * 0.6, ay + BH + 1, cx(4) + 24, py - 3, accent=True)
  arrow(cx(4) + BW - 24, py - 1, cx(5) + BW * 0.4, ay + BH + 3, accent=True)
  arrow(cx(5) + BW * 0.75, ay + BH + 1, cx(6) + 30, py - 3, dash=True)
  pill(cx(1) + BW / 2, "active · held", "accent")
  pill(cx(3) + BW / 2 + 10, "waiting · lease paused", "warn")
  pill(cx(5) + BW / 2 - 6, "approved · active", "ok")
  pill(cx(6) + BW / 2 + 6, "review → done", "muted")
  a(f'<text x="16" y="{H-16}" font-family="{SANS}" font-size="12" fill="{t["muted"]}">'
    f'Each step is an event in the item’s journal. Finished work rolls up into summaries on the plan map.</text>')
  a('</svg>')
  return "\n".join(o)

for name, t in THEMES.items():
  open(f"{sys.argv[1]}/flow-{name}.svg", "w").write(svg(t))
print("ok")
