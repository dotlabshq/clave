// Header and footer of the public pages (docs). The hosted service's web image replaces this file with the
// hosted site's own (pricing and legal links).
import { BrandMark } from "@/components/BrandMark";
import { NAV, SITE } from "@/lib/site";

export function Nav({ current }: { current?: string }) {
  return (
    <header className="nav">
      <div className="wrap nav-in">
        <a className="brand" href="/" aria-label="clave home"><BrandMark />clave</a>
        <nav className="nav-links" aria-label="Main">
          {NAV.map(([label, href]) => (
            <a key={href} href={href} aria-current={current === href ? "page" : undefined}>{label}</a>
          ))}
        </nav>
        <div className="nav-end">
          <a className="nav-signin" href={SITE.signInUrl}>Sign in</a>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-grid">
          <div>
            <a className="brand" href="/"><BrandMark />clave</a>
            <p style={{ margin: "14px 0 0", maxWidth: "34ch" }}>Agents and people, on one plan. Open source under Apache-2.0.</p>
          </div>
          <div>
            <h4>Docs</h4>
            <ul><li><a href="/docs/quickstart/agent">Agent quickstart</a></li><li><a href="/docs/mcp">MCP reference</a></li><li><a href="/docs/api">REST API</a></li></ul>
          </div>
          <div>
            <h4>For agents</h4>
            <ul><li><a href="/getting-started-ai.md">getting-started-ai.md</a></li><li><a href="/upgrade.md">upgrade.md</a></li><li><a href="/llms.txt">llms.txt</a></li><li><a href="/llms-full.txt">llms-full.txt</a></li><li><a href="/docs/reference.json">reference.json</a></li></ul>
          </div>
          <div>
            <h4>Source</h4>
            <ul><li><a href={SITE.repo}>GitHub</a></li><li><a href={`${SITE.repo}/blob/main/SECURITY.md`}>Security</a></li></ul>
          </div>
        </div>
      </div>
    </footer>
  );
}
