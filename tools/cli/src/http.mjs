// clave'in REST'i: site adresi + /v1/mcp (Flect önek siler; yerelde web aynı yolu API'ye geçirir).
// Kimlik cihaz akışından gelen kişi token'ı; org'a bağlı çağrılar X-Org-Id ile gider.

export class ApiError extends Error {
  constructor(status, code, message) { super(message || code); this.status = status; this.code = code; }
}

export function urls(site) {
  const base = site.replace(/\/+$/, "");
  return { site: base, api: `${base}/v1/mcp`, auth: `${base}/v1/auth`, mcp: `${base}/v1/mcp` };
}

export function client({ api, token, org = null, fetchImpl = fetch }) {
  return async function call(method, path, body) {
    const headers = { authorization: `Bearer ${token}`, accept: "application/json" };
    if (org) headers["x-org-id"] = org;
    if (body !== undefined) headers["content-type"] = "application/json";
    const r = await fetchImpl(`${api}${path}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(r.status, data.error ?? `http_${r.status}`, data.message ?? data.error);
    return data;
  };
}
