/**
 * Synchronize AI Gateway dynamic routes from local JSON files to the
 * Cloudflare API.
 *
 * For each file in `infra/routes/*.json` the script will:
 *   1. Create the route if it does not already exist on the gateway.
 *   2. Create a new version and deploy it if the route already exists.
 *
 * Routes present on the gateway but absent from the local directory are
 * left untouched (create/update only — no deletes).
 *
 * Inputs:
 *   - `.env`                     CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID
 *   - `terraform output -json`   ai_gateway.id  (gateway_id)
 *   - `infra/routes/*.json`      Route definitions (Cloudflare API format)
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import {
  callCloudflareApi,
  colors,
  logger,
  loadEnvFile,
  resolveProjectRoot,
} from "../lib/utils.mjs";

// ── Bootstrap ──────────────────────────────────────────────────

const projectRoot = resolveProjectRoot(import.meta.url);
loadEnvFile(path.join(projectRoot, ".env"));

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const ROUTES_DIR = path.join(projectRoot, "infra", "routes");
const INFRA_DIR = path.join(projectRoot, "infra");

// ── Helpers ────────────────────────────────────────────────────

/**
 * Read the AI Gateway ID from Terraform outputs.
 *
 * @returns {string} The gateway_id value.
 */
function getGatewayId() {
  const raw = execSync("terraform output -json", {
    cwd: INFRA_DIR,
    env: process.env,
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"],
  });

  const outputs = JSON.parse(raw);
  const gatewayId = outputs.ai_gateway?.value?.id;

  if (!gatewayId) {
    throw new Error(
      'Could not read ai_gateway.id from terraform outputs. Has "deploy:infra" been run?'
    );
  }

  return gatewayId;
}

/**
 * Load and validate all route JSON files from the routes directory.
 *
 * @returns {Array<{file: string, name: string, elements: Array}>}
 */
function loadRouteFiles() {
  if (!fs.existsSync(ROUTES_DIR)) {
    throw new Error(`Routes directory not found: ${ROUTES_DIR}`);
  }

  const files = fs
    .readdirSync(ROUTES_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();

  if (files.length === 0) {
    throw new Error(`No .json files found in ${ROUTES_DIR}`);
  }

  const routes = [];

  for (const file of files) {
    const filePath = path.join(ROUTES_DIR, file);
    let data;

    try {
      data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    } catch (err) {
      throw new Error(`Failed to parse ${file}: ${err.message}`);
    }

    if (!data.name || typeof data.name !== "string") {
      throw new Error(`${file}: missing or invalid "name" field`);
    }

    if (!Array.isArray(data.elements) || data.elements.length === 0) {
      throw new Error(`${file}: missing or empty "elements" array`);
    }

    // Verify required element types
    const types = new Set(data.elements.map((el) => el.type));
    if (!types.has("start")) {
      throw new Error(`${file}: elements must include a "start" element`);
    }
    if (!types.has("end")) {
      throw new Error(`${file}: elements must include an "end" element`);
    }

    routes.push({ file, name: data.name, elements: data.elements });
  }

  // Check for duplicate route names
  const names = routes.map((r) => r.name);
  const dupes = names.filter((n, i) => names.indexOf(n) !== i);
  if (dupes.length > 0) {
    throw new Error(`Duplicate route names across files: ${[...new Set(dupes)].join(", ")}`);
  }

  return routes;
}

/**
 * Fetch all existing dynamic routes on the gateway.
 *
 * @param {string} gatewayId
 * @returns {Promise<Map<string, string>>} Map of routeName -> routeId.
 */
async function listRemoteRoutes(gatewayId) {
  const endpoint = `/accounts/${ACCOUNT_ID}/ai-gateway/gateways/${gatewayId}/routes`;
  const json = await callCloudflareApi(endpoint);
  const routeMap = new Map();

  for (const route of json.data?.routes || []) {
    routeMap.set(route.name, route.id);
  }

  return routeMap;
}

/**
 * Create a brand-new route on the gateway.
 *
 * @param {string} gatewayId
 * @param {{name: string, elements: Array}} route
 */
async function createRoute(gatewayId, route) {
  const endpoint = `/accounts/${ACCOUNT_ID}/ai-gateway/gateways/${gatewayId}/routes`;
  await callCloudflareApi(endpoint, {
    method: "POST",
    body: JSON.stringify({ name: route.name, elements: route.elements }),
  });
}

/**
 * Update an existing route by creating a new version and deploying it.
 *
 * @param {string} gatewayId
 * @param {string} routeId
 * @param {{name: string, elements: Array}} route
 */
async function updateRoute(gatewayId, routeId, route) {
  // 1. Create a new version with the updated elements
  const versionEndpoint =
    `/accounts/${ACCOUNT_ID}/ai-gateway/gateways/${gatewayId}/routes/${routeId}/versions`;
  const versionJson = await callCloudflareApi(versionEndpoint, {
    method: "POST",
    body: JSON.stringify({ elements: route.elements }),
  });

  const versionId = versionJson.result?.version_id;
  if (!versionId) {
    throw new Error(
      `No version_id returned for route "${route.name}". Response: ${JSON.stringify(versionJson.result)}`
    );
  }

  // 2. Deploy the new version
  const deployEndpoint =
    `/accounts/${ACCOUNT_ID}/ai-gateway/gateways/${gatewayId}/routes/${routeId}/deployments`;
  await callCloudflareApi(deployEndpoint, {
    method: "POST",
    body: JSON.stringify({ version_id: versionId }),
  });
}

// ── Main ───────────────────────────────────────────────────────

async function main() {
  logger.step("Dynamic Route Sync");

  // 1. Read gateway ID from terraform
  logger.info("Reading gateway ID from terraform outputs");
  const gatewayId = getGatewayId();
  logger.ok(`Gateway: ${gatewayId}`);

  // 2. Load and validate local route files
  logger.info("Loading route definitions from infra/routes/");
  const localRoutes = loadRouteFiles();
  logger.ok(`Found ${localRoutes.length} route file(s): ${localRoutes.map((r) => r.name).join(", ")}`);

  // 3. Fetch existing remote routes
  logger.info("Fetching existing routes from gateway");
  const remoteRoutes = await listRemoteRoutes(gatewayId);
  if (remoteRoutes.size > 0) {
    logger.ok(`${remoteRoutes.size} existing route(s): ${[...remoteRoutes.keys()].join(", ")}`);
  } else {
    logger.ok("No existing routes on gateway");
  }

  // 4. Sync each route
  logger.step("Applying Routes");

  let created = 0;
  let updated = 0;
  let failed = 0;

  for (const route of localRoutes) {
    const existingId = remoteRoutes.get(route.name);

    try {
      if (existingId) {
        logger.info(`Updating "${route.name}" (${colors.dim}${existingId}${colors.reset})`);
        await updateRoute(gatewayId, existingId, route);
        logger.ok(`Updated "${route.name}"`);
        updated++;
      } else {
        logger.info(`Creating "${route.name}"`);
        await createRoute(gatewayId, route);
        logger.ok(`Created "${route.name}"`);
        created++;
      }
    } catch (err) {
      logger.fail(`"${route.name}" (${route.file}): ${err.message}`);
      failed++;
    }
  }

  // 5. Summary
  logger.step("Sync Complete");

  const parts = [];
  if (created > 0) parts.push(`${created} created`);
  if (updated > 0) parts.push(`${updated} updated`);
  if (failed > 0) parts.push(`${colors.red}${failed} failed${colors.reset}`);

  logger.ok(parts.join(", ") || "nothing to do");

  if (failed > 0) {
    throw new Error(`${failed} route(s) failed to sync`);
  }
}

main().catch((error) => {
  logger.fail(error.message);
  process.exitCode = 1;
});
