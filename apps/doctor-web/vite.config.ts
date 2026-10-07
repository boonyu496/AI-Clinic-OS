import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { drugImportOcrAssets } from "./drug-import-ocr-assets";

export default defineConfig({
  envDir: "../../",
  plugins: [react(), drugImportOcrAssets()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
