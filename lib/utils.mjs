/**
 * Shared CLI utilities for the CF-AIChat infrastructure scripts.
 *
 * All exports are pure functions with no side effects except where
 * explicitly documented (e.g. {@link loadEnvFile}, {@link callCloudflareApi}).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

/**
 * ANSI color escape codes for terminal output.
 *
 * @type {Object.<string, string>}
 */
export const colors = {
  reset: "\x1b[0m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
};

/**
 * Structured CLI logger with color-coded prefixes.
 *
 * Each method accepts a single string and prints it to stdout
 * with an appropriate icon and color.
 *
 * @example
 * logger.step("Infrastructure Validation");
 * logger.info("Checking environment variables");
 * logger.ok("CLOUDFLARE_API_TOKEN is valid");
 * logger.warn("RESOURCE_PREFIX missing, using default");
 * logger.fail("CLOUDFLARE_ACCOUNT_ID has invalid format");
 */
export const logger = {
  /** Print an info message with a blue ℹ prefix. */
  info: (msg) => console.log(`${colors.blue}ℹ${colors.reset}  ${msg}`),

  /** Print a success message with a green ✓ prefix. */
  ok: (msg) => console.log(`${colors.green}✓${colors.reset}  ${msg}`),

  /** Print a warning message with a yellow ⚠ prefix. */
  warn: (msg) => console.log(`${colors.yellow}⚠${colors.reset}  ${msg}`),

  /** Print a failure message with a red ✗ prefix. */
  fail: (msg) => console.log(`${colors.red}✗${colors.reset}  ${msg}`),

  /** Print a bold heading separator. */
  step: (msg) => console.log(`\n${colors.bold}${msg}${colors.reset}`),
};

/**
 * Load a `.env` file into `process.env`.
 *
 * Throws if the file does not exist or cannot be parsed.
 *
 * @param {string} filePath - Absolute path to the `.env` file.
 * @throws {Error} If the file is missing or dotenv parsing fails.
 *
 * @example
 * const projectRoot = resolveProjectRoot(import.meta.url);
 * loadEnvFile(path.join(projectRoot, ".env"));
 */
export function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing .env file at ${filePath}. Copy .env.example to .env first.`);
  }

  const result = dotenv.config({ path: filePath });
  if (result.error) {
    throw new Error(`Failed to parse .env file: ${result.error.message}`);
  }
}

/**
 * Resolve the project root directory from an `import.meta.url`.
 *
 * Assumes the calling module lives inside a first-level folder
 * (e.g. `scripts/` or `lib/`) under the project root.
 *
 * @param {string} metaUrl - `import.meta.url` from the calling module.
 * @returns {string} Absolute path to the project root.
 *
 * @example
 * const projectRoot = resolveProjectRoot(import.meta.url);
 */
export function resolveProjectRoot(metaUrl) {
  const __dirname = path.dirname(fileURLToPath(metaUrl));
  return path.resolve(__dirname, "..");
}

/**
 * Make an authenticated request to the Cloudflare API.
 *
 * Reads `CLOUDFLARE_API_TOKEN` from `process.env` for the Bearer token.
 * The caller is responsible for building the full endpoint path
 * (including the account ID segment when needed).
 *
 * @param {string} endpoint - Path relative to the API base (leading slash),
 *   e.g. `/accounts/abc123/ai-gateway/gateways/gw1/routes`.
 * @param {object} [options] - Fetch options (method, body, headers, etc.).
 * @returns {Promise<object>} Parsed JSON response.
 * @throws {Error} On HTTP errors or when the response `success` field is false.
 *
 * @example
 * const json = await callCloudflareApi(
 *   `/accounts/${accountId}/ai-gateway/gateways/${gwId}/routes`,
 *   { method: "POST", body: JSON.stringify({ name: "fast", elements: [] }) }
 * );
 */
export async function callCloudflareApi(endpoint, options = {}) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) {
    throw new Error("CLOUDFLARE_API_TOKEN is not set in the environment");
  }

  const url = `https://api.cloudflare.com/client/v4${endpoint}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    ...options.headers,
  };

  const response = await fetch(url, { ...options, headers });
  const json = await response.json();

  if (!response.ok || !json.success) {
    const msgs =
      json.errors
        ?.map((e) => {
          const path = e.source?.pointer || e.path || "";
          return path ? `${path}: ${e.message}` : e.message;
        })
        .join("; ") || response.statusText;
    throw new Error(`${options.method || "GET"} ${endpoint} failed: ${msgs}`);
  }

  return json;
}

/**
 * Validate a single environment variable.
 *
 * Supports optional defaults, custom test functions, and human-readable
 * hints for failure messages.
 *
 * @param {string} name - Environment variable name.
 * @param {string|undefined} value - Current value (may be `undefined` if unset).
 * @param {Object} options - Validation options.
 * @param {boolean} [options.required=false] - Whether the variable must be present.
 * @param {string} [options.default] - Default value to use when the variable is missing.
 * @param {function(string): boolean} options.test - Validation function that receives the final value.
 * @param {string} options.hint - Human-readable description of the expected format.
 * @returns {{valid: boolean, value: string, error?: string}} Validation result.
 *
 * @example
 * const result = validateEnvVar("RESOURCE_PREFIX", process.env.RESOURCE_PREFIX, {
 *   required: false,
 *   default: "aichat",
 *   test: (v) => /^[a-z]{1,8}$/.test(v),
 *   hint: "1-8 lowercase letters",
 * });
 * if (!result.valid) console.error(result.error);
 */
export function validateEnvVar(name, value, options) {
  const { required, default: defaultValue, test, hint } = options;

  let finalValue = value;

  if (!finalValue || finalValue.trim() === "") {
    if (required) {
      return { valid: false, value: "", error: `${name} is required but not set` };
    }
    if (defaultValue !== undefined) {
      finalValue = defaultValue;
    }
  }

  if (!test(finalValue)) {
    return {
      valid: false,
      value: finalValue,
      error: `${name}="${finalValue}" is invalid — expected ${hint}`,
    };
  }

  return { valid: true, value: finalValue };
}
