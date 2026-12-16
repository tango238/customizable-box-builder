import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// テストは vitest.config.ts (プラグインなし) を使う。
export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
});
