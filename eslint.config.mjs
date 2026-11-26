import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Camadas de UI: ui ← ds ← layout/shared ← features ← app (ver AGENTS.md).
const DS_WRAPPED_PRIMITIVES = {
  group: ["@/components/ui/button", "@/components/ui/card"],
  message: "Use o wrapper do design system (@/components/ds/button ou @/components/ds/card).",
};
const NO_FEATURES = {
  group: ["@/components/features/*", "@/components/features/**"],
  message: "Camadas inferiores (ui/ds/layout/shared) não podem importar de features.",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["app/**/*.{ts,tsx}", "components/features/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [DS_WRAPPED_PRIMITIVES] }],
    },
  },
  {
    files: ["components/layout/**/*.{ts,tsx}", "components/shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [DS_WRAPPED_PRIMITIVES, NO_FEATURES] },
      ],
    },
  },
  {
    files: ["components/ui/**/*.{ts,tsx}", "components/ds/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [NO_FEATURES] }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Bundle gerado do mail-worker (bun run build:mail-worker)
    "dist/**",
  ]),
]);

export default eslintConfig;
