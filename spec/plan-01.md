# Infrastructure Setup - Implementation Plan

## Summary

Replace the over-complex `validate-infra.mjs` with a clean, focused script. Extract reusable CLI utilities into `lib/utils.mjs`. Remove dead wrapper scripts. Add format validation for all environment variables with colored step logging.

## Changes

### Create

- `lib/utils.mjs` -- Shared utility library with JSDoc on every export:
  - `colors` -- ANSI escape constants
  - `logger` -- Structured colored logging (`info`, `ok`, `warn`, `fail`, `step`)
  - `loadEnvFile(filePath)` -- Load `.env` via dotenv, throw on missing/unparseable
  - `resolveProjectRoot(metaUrl)` -- Resolve project root from `import.meta.url`
  - `validateEnvVar(name, value, options)` -- Validate a single env var

### Rewrite

- `scripts/validate-infra.mjs` -- Clean structure:
  - `dotenv.config()` at top, no `loadEnv()` wrapper
  - Format validation for every variable with precise regex
  - Step-by-step colored logging
  - Named sequential functions: `checkVariables()`, `checkApiToken()`, `ensureTerraformInit()`
  - Defaults applied explicitly with logged warnings

### Delete

- `scripts/deploy-infra.mjs` -- No longer referenced
- `scripts/teardown-infra.mjs` -- No longer referenced

## Validation Rules

| Variable | Required | Default | Regex | On Invalid |
|----------|----------|---------|-------|------------|
| `CLOUDFLARE_API_TOKEN` | Yes | -- | `/^cf(ut\|at)_[A-Za-z0-9_-]{48,64}$/` | `fail` + exit |
| `CLOUDFLARE_ACCOUNT_ID` | Yes | -- | `/^[a-f0-9]{32}$/i` | `fail` + exit |
| `WORKERS_DEV_SUBDOMAIN` | Yes | -- | DNS label | `fail` + exit |
| `RESOURCE_PREFIX` | No | `aichat` | `/^[a-z]{1,8}$/` | `warn` + apply default |
| `RESOURCE_TAG` | No | `aichat` | `/^[a-z]{1,32}$/` | `warn` + apply default |

## API Token Check

- Call `GET /client/v4/user/tokens/verify`
- Hard fail on explicit "token is not active"
- Warn on network errors or HTTP non-2xx

## No Changes To

- `package.json` -- Already correct with `dotenv-cli` scripts
- `infra/*.tf` -- Terraform config is complete and validated
- `.env.example` -- Already documented
- `README.md` -- Already documented
