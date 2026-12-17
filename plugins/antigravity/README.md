# clave for Antigravity

An Antigravity plugin with two parts:

- clave's MCP server (`https://clave.one/v1/mcp`, Streamable HTTP);
- the `clave` skill, which teaches the agent how to start a session, pull and
  finish items, leave evidence, request approvals, and keep project memory.

## Install

From the Antigravity CLI (`agy`):

```
agy plugin install https://github.com/dotlabshq/clave/tree/main/plugins/antigravity
```

Or from a local checkout:

```
agy plugin install ./plugins/antigravity
```

## Sign in

After installing, open **Skills & Customizations** in Antigravity (or click the
**clave** sign-in card in chat) and authenticate with your clave account. The
browser opens on `clave.one`; sign in, pick the organization, choose **read and
write**, and pick the connection's **default agent** (for example `software`).
No API key or token is copied.

The connection appears on your account's Agents page under
`https://clave.one/account/agents`, where you can revoke it at any time.

## Validate

```
agy plugin validate --strict ./plugins/antigravity
```

## Publish to Antigravity Marketplace

1. Confirm `agy plugin validate --strict ./plugins/antigravity` passes
   with zero errors and zero warnings.
2. Push this directory to a public GitHub repository.
3. Submit via the partner intake form at `https://antigravity.google/docs/plugins`.

Once published under `antigravity-plugins-partners`, users can install it with:

- `antigravity://customizations/marketplaces/antigravity-plugins-partners/plugins/clave`
- `antigravity://plugin/clave?marketplace=antigravity-plugins-partners`
