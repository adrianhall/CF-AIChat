# CF-AIChat

Infrastructure for the AI Chat demo is managed with Terraform v1.14+ and the Cloudflare v5 provider.

## Prerequisites

- Node.js v22+
- pnpm v10.33+
- Terraform v1.14+

## Setup

Create a Cloudflare API token with the following `Account` permissions:

- `Workers Scripts : Edit`
- `D1 : Edit`
- `AI Gateway : Edit`
- `Access: Apps and Policies : Edit`

```bash
cp .env.example .env

# Edit .env, copy your Cloudflare API token and set your account ID and workers.dev subdomain

pnpm install
pnpm run deploy
```

## Teardown

Run `pnpm run teardown`.

This performs the same validation/init step before destroying the Terraform-managed infrastructure.
