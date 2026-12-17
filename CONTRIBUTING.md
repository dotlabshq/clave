# Contributing to clave

Thank you for helping. Bug reports, fixes, docs and small focused features are all welcome.

## Before you start

- **Security issues:** never in a public issue. Follow [SECURITY.md](SECURITY.md).
- **Bigger changes:** open an issue first and say what you want to change and why. Check
  [docs/adr](docs/adr/README.md): a decision recorded there is not reopened silently.
- **Out of scope here:**
  - billing and plan limits (the hosted service adds those through an extension that clave-api
    loads with `APP_EXTENSIONS`; self-hosted clave stays unlimited);
  - code that belongs to the baseworks realm services: sign-in, organizations, people, agents and
    keys (auth, org and iam), and foldbase.

## Set up

Node 22 and pnpm 9, Docker for the realm:

```
pnpm install
infra/realm/secrets.sh   # once: infra/realm/.env with fresh secrets
just realm-up            # foldbase, auth, org, iam and the gateway on http://localhost:4881
just realm-api           # clave-api from source on :3022
just realm-web           # clave-web from source on :3020; open http://localhost:4881
```

See [README.md](README.md) and [AGENTS.md](AGENTS.md) for the layout and the house rules.
AGENTS.md is written for people and coding agents alike.

## Making a change

1. Branch from `main`. Keep one change per pull request.
2. Add or update tests next to the code you change.
3. Before you push, these must pass:
   ```
   pnpm -r typecheck
   pnpm -F @clave/api exec vitest run --exclude '**/*.e2e.test.ts' --exclude '**/*.integration.test.ts'
   just realm-test          # the api's end-to-end tests against the local realm
   just docs-check          # the generated reference matches the code
   just plugins-check       # the agent plugins match plugins/shared
   ```
4. Update the docs that describe what you changed: `apps/web/content/docs`, `docs/reference`
   (`just docs`), the self-host guide, an ADR for a new decision.
5. Open the pull request with what changed, why, and how you checked it.

Commits and docs are written in plain English. Short sentences, no marketing words.

## Checks and releases

Every pull request runs `.github/workflows/ci.yml`:

- typecheck, unit tests, `just docs-check`, `just plugins-check` and the web build;
- the API's e2e tests against a local realm started from `infra/realm`.

A maintainer releases by pushing a tag `vX.Y.Z`. `.github/workflows/release.yml` then publishes
`ghcr.io/dotlabshq/clave-api` and `clave-web` for linux/amd64 and linux/arm64, tagged `X.Y.Z`, `X.Y`
and `latest`. `selfhost/` pins `CLAVE_VERSION` to an exact version.

## License

By contributing you agree that your contribution is licensed under the
[Apache License 2.0](LICENSE), the license of this repository.
