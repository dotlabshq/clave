"use client";

// Token üret: secret yalnız bu yanıtta gelir ve yalnız bu bileşenin durumunda durur (adres satırına,
// cookie'ye ya da depoya yazılmaz). Sayfadan çıkınca gider; iam yalnız hash'ini tutar.
import { useRouter } from "next/navigation";
import { useState } from "react";

export function TokenIssuer({ endpoint, extra, labelField, button, mcpUrl }: {
  endpoint: string;
  /** Her istekle giden sabit alanlar (ör. agent adı). */
  extra?: Record<string, string>;
  /** Kullanıcının yazdığı alan: [alan adı, etiket, zorunlu mu]. */
  labelField: [string, string, boolean];
  button: string;
  mcpUrl: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const router = useRouter();

  async function issue(form: FormData) {
    setBusy(true); setError(null); setSecret(null); setCopied(false);
    const r = await fetch(endpoint, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...extra, [labelField[0]]: String(form.get(labelField[0]) ?? "").trim() }),
    }).catch(() => null);
    const out = (await r?.json().catch(() => ({}))) as { secret?: string; message?: string } | undefined;
    setBusy(false);
    if (!r?.ok || !out?.secret) return setError(out?.message ?? "Could not issue the token, try again");
    setSecret(out.secret);
    router.refresh(); // listede yeni token (yalnız başı) görünsün; secret bu bileşende kalır
  }

  return (
    <div className="token-issuer">
      <form className="setup-form" action={issue}>
        <label>{labelField[1]}<input name={labelField[0]} required={labelField[2]} maxLength={40} /></label>
        <button className="app-btn" disabled={busy}>{busy ? "Issuing…" : button}</button>
      </form>
      {error && <p className="setup-msg err" role="alert">{error}</p>}
      {secret && (
        <div className="token-secret" role="status">
          <p><b>Copy the token now:</b> it won't be shown again. After a reload, the list only shows its prefix.</p>
          <div className="token-row">
            <code>{secret}</code>
            <button type="button" className="app-btn" onClick={() => navigator.clipboard.writeText(secret).then(() => setCopied(true))}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="token-use">Connect Claude Code (MCP):</p>
          <pre>{`claude mcp add --transport http clave ${mcpUrl} \\\n  --header "Authorization: Bearer ${secret}"`}</pre>
        </div>
      )}
    </div>
  );
}
