# CF-AIChat

Infrastructure for the AI Chat demo is managed with Terraform v1.14+ and the Cloudflare v5 provider.

## Prerequisites

- Node.js v22+
- pnpm v10.33+
- Terraform v1.14+

## Authentication

The application uses Cloudflare Access with One-time PIN (OTP) authentication.
Before deploying, you must set up an OTP identity provider:

1. Open the [Cloudflare One dashboard](https://one.dash.cloudflare.com).
2. Go to **Integrations** > **Identity providers**.
3. Select **Add new identity provider** > **One-time PIN**.
4. After creation, copy the **Identity Provider ID** shown in the provider details.
5. Paste it into your `.env` file as `CLOUDFLARE_ACCESS_IDP_ID`.

When users visit the application they will be prompted to enter their email
address. Cloudflare sends a one-time PIN to that address. After successful
authentication, a user record is created automatically on first access.

## Setup

Create a Cloudflare API token with the following `Account` permissions:

- `Workers Scripts : Edit`
- `D1 : Edit`
- `AI Gateway : Edit`
- `Access: Apps and Policies : Edit`

```bash
cp .env.example .env

# Edit .env — set your Cloudflare API token, account ID, workers.dev subdomain,
# team domain, and the OTP Identity Provider ID (see "Authentication" above).

pnpm install
pnpm run deploy
```

## Teardown

Run `pnpm run teardown`.

This performs the same validation/init step before destroying the Terraform-managed infrastructure.
