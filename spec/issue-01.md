# Infrastructure Setup

The purpose of this task is to set up the infrastructure required to run the AI Chat system.

Infrastructure setup uses Terraform v1.14 and the latest Cloudflare v5 provider.  

## Infrastructure to set up

- Worker named 'aichat'
  - Enable observability
  - Disable logpush
  - Add tags 'aichat'
- D1 database named 'aichat-db'
  - Ensure you set `read_replication` mode to 'disabled'
- AI Gateway named 'aichat-aigw'
  - Disable logpush
- AI Gateway Dynamic Routing
  - If possible, read `elements` from a JSON file
  - Three dynamic routes
    - `fast` - always uses model `@cf/zai-org/glm-4.7-flash`
    - `normal` - always uses model `@cf/meta/llama-3.3-70b-instruct-fp8-fast`
    - `max` - always uses model `@cf/openai/gpt-oss-120b`

The basic premise here is to set up ALL the infra we need so that we can easily tear it down when done.

Each resource has a prefix (`aichat` by default) that can be set in the `.env` file.  Similarly, a common tag 'aichat' is added - this can be set separately from the resource prefix.

The terraform files will live in `infra` - this will have it's own .gitignore file so that the terraform files are ignored properly.  Even though "normally", the .hcl file is checked in, for a "demo" that will be distributed, it's better to ignore it.

## Set up instructions

The developer will be informed of the following (in README.md)

1. Copy `.env.example` to `.env`
2. Update the `.env` with the appropriate values (API token, workers.dev sub-domain)
3. Run `pnpm run deploy:infra`

Multiple scripts will be involved here.  The main one will be `scripts/predeploy-infra.mjs` (run via `predeploy:infra` script) that will:

- Check that .env has required values (using dotenv) and fail if not
- If possible, use the Cloudflare API and the provided API token to validate that the token has the right permissions
- Run `terraform init` if it has not been run before.

This enables early rejection.

## Tear down instructions

The developer will be informed of the following (in README.md)

1. Run `pnpm run teardown:infra`

This will ensure the infrastructure is properly removed when no longer needed.
