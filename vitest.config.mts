import { defineConfig } from "vitest/config";

// Server-side code only (no jsdom): see the Day 4 design for why UI tests are out of scope.
export default defineConfig({
  // Resolves the "@/..." alias from tsconfig.json (built into Vite).
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    // Integration files share one test database, so files run one at a time.
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 20_000,
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts", "src/app/**/route.ts"],
      exclude: ["**/*.test.ts"],
      reporter: ["text-summary", "text"],
    },
  },
});
