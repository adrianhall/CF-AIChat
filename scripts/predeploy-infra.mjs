import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";

const scriptPath = fileURLToPath(import.meta.url);
const scriptDir = path.dirname(scriptPath);

export const projectRoot = path.resolve(scriptDir, "..");
export const infraDir = path.join(projectRoot, "infra");

const envPath = path.join(projectRoot, ".env");
const requiredEnvVars = [
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  "WORKERS_DEV_SUBDOMAIN",
];

export function loadEnv() {
  if (!fs.existsSync(envPath)) {
    throw new Error("Missing .env file. Copy .env.example to .env before deploying infrastructure.");
  }

  const result = dotenv.config({ path: envPath });
  if (result.error) {
    throw result.error;
  }

  process.env.RESOURCE_PREFIX ||= "aichat";
  process.env.RESOURCE_TAG ||= "aichat";
}

function validateEnv() {
  const missing = requiredEnvVars.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables in .env: ${missing.join(", ")}`);
  }
}

async function validateApiToken() {
  console.log("Validating Cloudflare API token...");

  try {
    const response = await fetch("https://api.cloudflare.com/client/v4/user/tokens/verify", {
      headers: {
        Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      console.warn(`Warning: Cloudflare token verification returned HTTP ${response.status}.`);
      return;
    }

    const payload = await response.json();
    if (!payload.success) {
      throw new Error(payload.errors?.map((error) => error.message).join("; ") || "token verification failed");
    }

    if (payload.result?.status !== "active") {
      throw new Error(`token status is ${payload.result?.status || "unknown"}`);
    }
  } catch (error) {
    console.warn(`Warning: unable to fully validate the API token before deploy: ${error.message}`);
  }
}

function ensureTerraformInitialized() {
  const terraformDir = path.join(infraDir, ".terraform");
  if (fs.existsSync(terraformDir)) {
    console.log("Terraform already initialized.");
    return;
  }

  console.log("Initializing Terraform in infra/...");
  execSync("terraform init", {
    cwd: infraDir,
    env: process.env,
    stdio: "inherit",
  });
}

export async function predeployInfra() {
  loadEnv();
  validateEnv();
  await validateApiToken();
  ensureTerraformInitialized();
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  predeployInfra().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
