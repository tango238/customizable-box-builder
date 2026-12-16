import { defineConfig } from "vitest/config";

// DOM が要るテストは、ファイル先頭の `// @vitest-environment jsdom` で切り替える。
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    testTimeout: 60_000,
  },
});
