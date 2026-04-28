import { defineConfig } from "vitest/config";

/**
 * Root vitest config — defines the test projects and shared coverage settings.
 *
 * Two projects run in parallel:
 *   - "worker" — backend tests in workerd (via vitest.worker.config.ts)
 *   - "app"    — frontend tests in happy-dom
 *
 * Coverage is collected across both projects into a single combined report.
 */
export default defineConfig({
  test: {
    projects: [
      // Worker project — uses its own config file because it needs the
      // async cloudflareTest() vite plugin for workerd pool support.
      "vitest.worker.config.ts",

      // App project — React component and unit tests.
      {
        plugins: [(await import("@vitejs/plugin-react")).default()],
        test: {
          name: "app",
          environment: "happy-dom",
          include: ["test/app/**/*.test.{ts,tsx}"],
          setupFiles: ["./test/app/setup.ts"],
        },
      },
    ],
    coverage: {
      provider: "istanbul",
      reporter: ["text", "lcov"],
      reportsDirectory: "./coverage",
      include: [
        "src/api/**/*.ts",
        "src/db/**/*.ts",
        "src/repositories/**/*.ts",
        "src/lib/**/*.ts",
        "src/app/**/*.{ts,tsx}",
      ],
      exclude: ["src/env.d.ts", "src/app/main.tsx"],
      thresholds: {
        statements: 90,
        branches: 90,
        functions: 90,
        lines: 90,
      },
    },
  },
});
