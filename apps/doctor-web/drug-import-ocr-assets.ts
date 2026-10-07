import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

// Package assets remain unmodified. Serve them from the clinic app, including in dev.
export function drugImportOcrAssets(): Plugin {
  const require = createRequire(import.meta.url);
  const files = new Map(
    ["chi_sim", "eng"].map((language) => [
      `/drug-import-ocr/v1/${language}.traineddata.gz`,
      require.resolve(
        `@tesseract.js-data/${language}/4.0.0_best_int/${language}.traineddata.gz`,
      ),
    ]),
  );
  return {
    name: "clinic-drug-import-ocr-assets",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = files.get(request.url?.split("?")[0] ?? "");
        if (!file) {
          next();
          return;
        }
        response.setHeader("Content-Type", "application/gzip");
        response.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const [url, path] of files) {
        this.emitFile({
          type: "asset",
          fileName: url.slice(1),
          source: readFileSync(path),
        });
      }
    },
  };
}
