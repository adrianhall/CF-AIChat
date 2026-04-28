# CF-AIChat

Infrastructure for the AI Chat demo is managed with Terraform v1.14+ and the Cloudflare v5 provider.

## Prerequisites

- Node.js
- pnpm
- Terraform v1.14+

## Setup

1. Copy `.env.example` to `.env`.
2. Update `.env` with your Cloudflare API token, account ID, and workers.dev subdomain.
3. Install dependencies with `pnpm install`.
4. Run `pnpm run deploy:infra`.

The deploy script validates the `.env` file, verifies the API token when possible, initializes Terraform on first run, and then applies the infrastructure in `infra/`.

## Teardown

Run `pnpm run teardown:infra`.

This performs the same validation/init step before destroying the Terraform-managed infrastructure.

## Notes

- The Terraform working files in `infra/` are intentionally ignored, including `.terraform.lock.hcl`, to keep the demo distribution lightweight.
- The same `.env` file is used by the helper scripts today and can be reused by Wrangler later.
