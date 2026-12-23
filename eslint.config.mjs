import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Native build output contains generated JS and compressed asset blobs.
    "src-tauri/target/**",
    "src-tauri/gen/**",
    // Generated test, coverage and Playwright reports and browser profiles.
    "test-results/**",
    "playwright-report/**",
    "html-report/**",
    "blob-report/**",
    "coverage/**",
  ]),
]);

export default eslintConfig;
