import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import prettier from "eslint-config-prettier";
import globals from "globals";

export default tseslint.config(
  // Global ignores — only lint src/
  { ignores: ["dist/", "node_modules/", "scripts/", "lib/", "infra/", "test/", "migrations/", "*.mjs"] },

  // Base recommended rules
  js.configs.recommended,
  ...tseslint.configs.recommended,

  // React app — browser globals + hooks rules
  {
    files: ["src/app/**/*.{ts,tsx}"],
    languageOptions: {
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },

  // Disable rules that conflict with Prettier (must be last)
  prettier,
);
