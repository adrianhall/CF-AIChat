import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import {
  colors,
  logger,
  loadEnvFile,
  resolveProjectRoot,
  validateEnvVar,
} from "../lib/utils.mjs";

// ── Load .env immediately ──────────────────────────────────────
const projectRoot = resolveProjectRoot(import.meta.url);
loadEnvFile(path.join(projectRoot, ".env"));

// ── Validation rules ───────────────────────────────────────────
const RULES = {
  CLOUDFLARE_API_TOKEN: {
    required: true,
    test: (v) => /^cf(ut|at)_[A-Za-z0-9_-]{48,64}$/.test(v),
    hint: "cfut_ or cfat_ prefix followed by 48-64 alphanumeric/hyphen/underscore chars",
  },
  CLOUDFLARE_ACCOUNT_ID: {
    required: true,
    test: (v) => /^[a-f0-9]{32}$/i.test(v),
    hint: "32-character hex string",
  },
  WORKERS_DEV_SUBDOMAIN: {
    required: true,
    test: (v) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(v),
    hint: "valid DNS label (lowercase alphanumeric + hyphens, 1-63 chars)",
  },
  CLOUDFLARE_TEAM_DOMAIN: {
    required: true,
    test: (v) => /^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/.test(v),
    hint: "Zero Trust team domain (e.g., my-team.cloudflareaccess.com)",
  },
  RESOURCE_PREFIX: {
    required: false,
    default: "aichat",
    test: (v) => /^[a-z]{1,8}$/.test(v),
    hint: "1-8 lowercase letters",
  },
  RESOURCE_TAG: {
    required: false,
    default: "aichat",
    test: (v) => /^[a-z]{1,32}$/.test(v),
    hint: "1-32 lowercase letters",
  },
};

const infraDir = path.join(projectRoot, "infra");

// ── Steps ──────────────────────────────────────────────────────

function checkVariables() {
  logger.step("Checking environment variables");

  let hadError = false;

  for (const [name, rule] of Object.entries(RULES)) {
    const raw = process.env[name];
    const result = validateEnvVar(name, raw, rule);

    if (!result.valid) {
      if (rule.required) {
        logger.fail(result.error);
        hadError = true;
      } else {
        logger.warn(`${result.error} — using default "${rule.default}"`);
        process.env[name] = rule.default;
        logger.ok(`${name}: ${process.env[name]} (default)`);
      }
      continue;
    }

    // Apply default if the value was empty but valid
    if (!raw && rule.default !== undefined) {
      process.env[name] = rule.default;
      logger.info(`${name}: using default "${rule.default}"`);
    }

    // Redact token in logs
    if (name === "CLOUDFLARE_API_TOKEN") {
      logger.ok(`${name}: ${colors.dim}********${colors.reset}`);
    } else {
      logger.ok(`${name}: ${result.value}`);
    }
  }

  if (hadError) {
    throw new Error("One or more required environment variables are invalid.");
  }
}

async function checkApiToken() {
  logger.step("Validating Cloudflare API token");

  try {
    const response = await fetch("https://api.cloudflare.com/client/v4/user/tokens/verify", {
      headers: {
        Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      logger.warn(`Token verification returned HTTP ${response.status}. Continuing anyway.`);
      return;
    }

    const payload = await response.json();
    if (!payload.success) {
      throw new Error(
        payload.errors?.map((error) => error.message).join("; ") || "token verification failed"
      );
    }

    if (payload.result?.status !== "active") {
      throw new Error(`token status is ${payload.result?.status || "unknown"}`);
    }

    logger.ok("Token is active");
  } catch (error) {
    logger.warn(`Unable to validate token: ${error.message}. Continuing anyway.`);
  }
}

function ensureTerraformInitialized() {
  logger.step("Checking Terraform initialization");

  const terraformDir = path.join(infraDir, ".terraform");
  if (fs.existsSync(terraformDir)) {
    logger.ok("Terraform already initialized");
    return;
  }

  logger.info("Initializing Terraform in infra/...");
  execSync("terraform init", {
    cwd: infraDir,
    env: process.env,
    stdio: "inherit",
  });
  logger.ok("Terraform initialized");
}

// ── Main ───────────────────────────────────────────────────────

async function main() {
  logger.step("Infrastructure Validation");

  checkVariables();
  await checkApiToken();
  ensureTerraformInitialized();

  logger.step("All checks passed");
}

main().catch((error) => {
  logger.fail(error.message);
  process.exitCode = 1;
});
