# Self-hosting clave

The whole stack from the published images, behind one gateway: clave's web and api, and the realm
they sign in through (auth, org, iam, foldbase). `/` opens the panel at `/app`.

```
./secrets.sh                  # .env from .env.example, with fresh secrets (once)
docker compose up -d --wait
open http://localhost:8080    # sign in, name your org
```

Sign in as `admin` with `AUTH_DEV_PASSWORD` from `.env`, create the org, and the setup wizard opens.
Agents connect to `http://localhost:8080/v1/mcp` and sign in through the same realm
([docs/mcp](https://clave.one/docs/mcp)).

Self-hosted clave has every feature and no limits. Plans and billing exist only on the hosted
service, as an extension clave-api loads when `APP_EXTENSIONS` names one; nothing here sets it.

## How it relates to the hosted service

clave.one runs the same images with the same paths (`traefik/routes.yml` here), plus its billing
extension and its site. Its deployment files are kept privately.

## Before you expose it

The defaults are for trying it on your own machine. On a public address:

- serve it over HTTPS with a TLS proxy in front of the gateway, and set
  `CLAVE_ORIGIN=https://…` and `REALM_NODE_ENV=production`;
- set `CLAVE_TRUSTED_PROXIES` to your proxy's address, so the gateway trusts its
  `X-Forwarded-*` headers;
- keep `CLAVE_BIND=127.0.0.1` when the proxy runs on the same machine: Docker publishes ports
  past ufw and similar firewalls;
- for a team, sign in through your OIDC provider (`AUTH_DEV_MODE=0` and the `OIDC_*` settings).
  The sign-in page shows its button on its own.

## Data and backups

Everything is in the `foldbase-data` volume: the realm (people, orgs, agents, keys) and clave's
plans, as events. Stop the stack and copy the volume to back it up. An org's plan can also be
exported and restored on its own from Settings › Data, or with `clave_export_org`.

## Upgrading

Set `CLAVE_VERSION` to the new release (api and web move together), run `./secrets.sh` again (it
only adds what a release needs), then `docker compose up -d --wait`. Read
[UPGRADE.md](../docs/UPGRADE.md) first.

## Tested

2026-12-17 on macOS (Apple silicon): clave-api and clave-web built from this repository (tag
`selfhost-test`, native arm64) and the realm images above, on port 4891, from an empty volume.
`./secrets.sh`, `docker compose up -d --wait` (it returns once api and web answer `/healthz`), sign-in
with the form, a new org, the setup wizard, the panel and Settings. Through the gateway: `/` goes to
`/app` and on to sign-in, `/docs` and `/llms.txt` answer, `/pricing` is 404, `/v1/mcp` asks for a
token, and both OAuth metadata documents answer. clave-api's `/admission` (for org-service only) is
not routed at the root, and through `/v1/mcp/admission` it answers 404 (the gateway's
`X-Forwarded-Prefix`).
Upgrading from 0.18.1 to 0.19.0 (same machine, 0.19.0 built locally): the org, its items and a held
claim stay, an agent over MCP goes on working, and the panel opens. Going back to 0.18.1 also starts
and reads the same plan. 0.19.0 to 0.19.1 and back was tried the same way.
Not tested: OIDC sign-in, HTTPS with `REALM_NODE_ENV=production`, and the published amd64 images.

## Reporting a security issue

See [SECURITY.md](../SECURITY.md): report privately, never in a public issue.
