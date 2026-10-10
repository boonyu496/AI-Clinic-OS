import QRCode from "qrcode";

/** Standard QR encoding; the decoder regression tests guard actual scanability. */
export function generateQrMatrix(text: string): boolean[][] {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  return Array.from({ length: modules.size }, (_, row) =>
    Array.from({ length: modules.size }, (_, col) =>
      Boolean(modules.get(row, col)),
    ),
  );
}

export function generateQrSvg(text: string, size = 180): string {
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  // At least four white modules on every side, with whole-pixel module edges.
  const cellSize = Math.floor(size / (n + 8));
  if (cellSize < 1) throw new Error("QR image is too small for this link");
  const padding = Math.floor((size - n * cellSize) / 2);

  let rects = "";
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (matrix[row]?.[col]) {
        const x = padding + col * cellSize;
        const y = padding + row * cellSize;
        rects += `<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" fill="#061D22"/>`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#ffffff" rx="8"/>${rects}</svg>`;
}
