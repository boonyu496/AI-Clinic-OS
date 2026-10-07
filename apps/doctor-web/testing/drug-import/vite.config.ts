import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { drugImportOcrAssets } from "../../drug-import-ocr-assets";
export default defineConfig({
  plugins: [react(), drugImportOcrAssets()],
  server: {
    host: "127.0.0.1",
    port: 15174,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3401",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
    },
  },
});
