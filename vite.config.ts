import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 静的配信だけの Worker。テストは vitest.config.ts (プラグインなし) を使う。
export default defineConfig({
  plugins: [react(), cloudflare()],
  worker: { format: "es" },
});
