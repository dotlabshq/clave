// Public pages (docs, sign-in): links and the generated reference in one place. The hosted service's
// marketing site (home, pricing, legal) is not here: the hosted service adds it to its own web image.
import reference from "@/content/reference.json";

export { reference };

export const SITE = {
  origin: "https://clave.one",
  mcpUrl: "https://clave.one/v1/mcp",
  repo: "https://github.com/dotlabshq/clave",
  startUrl: "/start",
  signInUrl: "/login",
};

export const NAV = [
  ["Docs", "/docs"],
  ["GitHub", SITE.repo],
] as const;
