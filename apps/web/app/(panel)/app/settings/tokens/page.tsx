// Ayarlar › Erişim token'ları: kişisel API token'ların (iam `cli`). Senin rolünle çalışır; oluştururken
// aktif org token'ın org'u olur. Claude Code ya da bir betik seninle aynı yetkiyle bağlanır.
// REALM_PAGES=1 (#173): ekran iam-service'in /account/tokens sayfası; burası oraya yönlendirir.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { TokenIssuer } from "@/components/TokenIssuer";
import { publicOrigin } from "@/lib/http";
import { activeOrg } from "@/lib/orgs";
import { accountPagePath, realmPages } from "@/lib/realm";
import { loadMyTokens, when } from "@/lib/tokens";
import "../plan/setup.css";

export const dynamic = "force-dynamic";

export default async function TokenSettings({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const [{ ok, error }, org, h] = await Promise.all([searchParams, activeOrg(), headers()]);
  if (!org) return null;
  if (realmPages()) redirect(accountPagePath("tokens", { returnTo: "/app/settings" }));
  const tokens = await loadMyTokens();
  return (
    <div className="setup">
      <header className="settings-head">
        <h1>Access tokens</h1>
        <p>A personal token acts as you, with your role (Claude Code, scripts). What it does is recorded under your name. If an agent does the work, issue it its own token under Agents.</p>
      </header>
      {ok === "revoke" && <p className="setup-msg ok" role="status">Token revoked; requests with it now get 401.</p>}
      {error && <p className="setup-msg err" role="alert">{error}</p>}
      <section className="setup-sec">
        <h2>Your tokens <span className="setup-count">{tokens.length}</span></h2>
        <ul className="setup-list">
          {tokens.length === 0 && <li><span className="setup-empty">No tokens yet.</span></li>}
          {tokens.map((t) => (
            <li key={t.id}>
              <b>{t.name}</b>
              <span className="setup-meta"><code>{t.key_prefix}…</code> · created {when(t.created_at)} · last used {when(t.last_used_at)}</span>
              <form className="setup-inline" method="post" action="/app/settings/tokens/save">
                <input type="hidden" name="id" value={t.id} />
                <button className="setup-link">Revoke</button>
              </form>
            </li>
          ))}
        </ul>
        <TokenIssuer endpoint="/app/settings/tokens/token" labelField={["name", `Name (for ${org.name})`, true]} button="Issue token" mcpUrl={`${publicOrigin(h)}/v1/mcp`} />
      </section>
    </div>
  );
}
