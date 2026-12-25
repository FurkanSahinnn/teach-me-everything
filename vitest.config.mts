import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// Vitest discovers ALL *.test.ts / *.spec.ts by default; Playwright lives
// in tests/e2e/*.e2e.ts and uses an incompatible runner — exclude here
// defensively so `npm run test:run` stays scoped to unit/dom suites even
// if someone later names an E2E file `*.test.ts`.
const exclude = [
  "**/node_modules/**",
  "**/dist/**",
  "**/.next/**",
  "tests/e2e/**",
];

// Suites that run in jsdom. Everything else runs in node, unless the file
// starts with a `@vitest-environment` comment, which wins in both projects.
const domTests = [
  "src/lib/db/**/*.test.ts",
  "src/lib/crypto/**/*.test.ts",
  "src/lib/ai/tool-handlers.test.ts",
  "src/components/**/*.test.tsx",
  "**/*.dom.test.ts",
];

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(here, "src"),
    },
  },
  test: {
    // The two projects must stay complementary, or a test file would run twice
    // or not at all.
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          exclude: [...exclude, ...domTests],
        },
      },
      {
        extends: true,
        test: { name: "dom", environment: "jsdom", include: domTests, exclude },
      },
    ],
    setupFiles: ["./vitest.setup.ts"],
    globals: false,
    css: false,
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/app/**",
        "src/components/**",
        "src/i18n/**",
        "src/stores/**",
        "src/hooks/**",
        "src/lib/fixtures/**",
        "src/lib/db/hooks.ts",
        "src/lib/db/seed.ts",
        "src/**/*.d.ts",
      ],
    },
  },
});
