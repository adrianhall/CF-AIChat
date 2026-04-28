/// <reference types="@cloudflare/workers-types" />
/// <reference types="vite/client" />

/**
 * Worker bindings defined in wrangler.jsonc.
 *
 * This interface is maintained manually because wrangler.jsonc is generated
 * (and git-ignored), so `wrangler types` cannot run in CI without infra.
 */
interface Env {
  /** Workers Static Assets binding */
  ASSETS: Fetcher;
  /** D1 database binding */
  DB: D1Database;
  /** Workers AI binding */
  AI: Ai;
  /** AI Gateway name for use with env.AI.gateway(name) */
  AI_GATEWAY_NAME: string;
}
