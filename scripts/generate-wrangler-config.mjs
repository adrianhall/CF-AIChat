/**
 * Generate wrangler.jsonc from wrangler.jsonc.orig + Terraform outputs.
 *
 * 1. Reads Terraform outputs via `terraform -chdir=infra output -json`.
 * 2. Parses the JSONC template (stripping comments).
 * 3. Replaces placeholder values with real infrastructure IDs.
 * 4. Sets compatibility_date to today's date.
 * 5. Writes the result to wrangler.jsonc (git-ignored).
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import stripJsonComments from "strip-json-comments";
import { logger, loadEnvFile, resolveProjectRoot } from "../lib/utils.mjs";

const projectRoot = resolveProjectRoot(import.meta.url);
loadEnvFile(path.join(projectRoot, ".env"));

/**
 * Run `terraform output -json` and return the parsed object.
 *
 * @returns {Record<string, { value: unknown }>}
 */
function getTerraformOutputs() {
  logger.step("Reading Terraform outputs");

  const raw = execSync("terraform -chdir=infra output -json", {
    cwd: projectRoot,
    env: process.env,
    encoding: "utf-8",
  });

  const outputs = JSON.parse(raw);
  logger.ok("Terraform outputs loaded");
  return outputs;
}

/**
 * Read and parse wrangler.jsonc.orig, stripping JSONC comments.
 *
 * @returns {Record<string, unknown>}
 */
function readTemplate() {
  const templatePath = path.join(projectRoot, "wrangler.jsonc.orig");

  if (!fs.existsSync(templatePath)) {
    throw new Error("Missing wrangler.jsonc.orig template file");
  }

  const raw = fs.readFileSync(templatePath, "utf-8");
  return JSON.parse(stripJsonComments(raw));
}

function main() {
  logger.step("Generating wrangler.jsonc");

  const outputs = getTerraformOutputs();
  const config = readTemplate();

  // ── Replace placeholders with Terraform outputs ──────────────
  config.name = outputs.worker.value.name;
  config.compatibility_date = new Date().toISOString().split("T")[0];

  config.d1_databases[0].database_id = outputs.d1_database.value.id;
  config.d1_databases[0].database_name = outputs.d1_database.value.name;
  // migrations_dir is preserved from the template (no replacement needed)

  config.vars.AI_GATEWAY_NAME = outputs.ai_gateway.value.id;

  // ── Write result ─────────────────────────────────────────────
  const outPath = path.join(projectRoot, "wrangler.jsonc");
  fs.writeFileSync(outPath, JSON.stringify(config, null, 2) + "\n", "utf-8");

  logger.ok(`Written to ${path.relative(projectRoot, outPath)}`);
  logger.step("Wrangler configuration generated");
}

main();
