import { describe, expect, it } from "vitest";
import jsQR from "jsqr";
import { generateQrMatrix, generateQrSvg } from "./qr-code-svg";

function decodeSvg(text: string, size: number): string | undefined {
  const svg = new DOMParser().parseFromString(
    generateQrSvg(text, size),
    "image/svg+xml",
  );
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  for (const rect of svg.querySelectorAll('rect[fill="#061D22"]')) {
    const x = Number(rect.getAttribute("x"));
    const y = Number(rect.getAttribute("y"));
    const width = Number(rect.getAttribute("width"));
    const height = Number(rect.getAttribute("height"));
    for (let row = Math.ceil(y); row < y + height && row < size; row++) {
      for (let col = Math.ceil(x); col < x + width && col < size; col++) {
        const offset = (row * size + col) * 4;
        pixels[offset] = 6;
        pixels[offset + 1] = 29;
        pixels[offset + 2] = 34;
      }
    }
  }
  return jsQR(pixels, size, size)?.data;
}

describe("qr-code-svg", () => {
  it.each([160, 180, 200, 256])(
    "decodes the actual capture SVG back to its exact URL at %i px",
    (size) => {
      const url = "https://clinic.boonai.cn/scribe-capture";
      expect(decodeSvg(url, size)).toBe(url);
    },
  );

  it.each([
    "https://clinic-preview.boonai.cn/scribe-capture",
    "https://clinic.boonai.cn/scribe-capture?encounterId=enc-00001&practitionerId=prac-00001",
    `https://clinic.boonai.cn/scribe-capture?return=${"a".repeat(180)}`,
    "https://clinic.boonai.cn/scribe-capture?label=手机采音",
  ])("decodes supported capture links without truncation: %s", (url) => {
    expect(decodeSvg(url, 256)).toBe(url);
  });

  it("keeps at least four white modules around whole-pixel QR modules", () => {
    const size = 160;
    const svg = new DOMParser().parseFromString(
      generateQrSvg("https://clinic.boonai.cn/scribe-capture", size),
      "image/svg+xml",
    );
    for (const rect of svg.querySelectorAll('rect[fill="#061D22"]')) {
      const x = Number(rect.getAttribute("x"));
      const y = Number(rect.getAttribute("y"));
      const width = Number(rect.getAttribute("width"));
      const height = Number(rect.getAttribute("height"));
      expect([x, y, width, height].every(Number.isInteger)).toBe(true);
      expect(
        Math.min(x, y, size - x - width, size - y - height),
      ).toBeGreaterThanOrEqual(4 * width);
    }
  });

  it("generates a valid square matrix and SVG for scribe capture URL", () => {
    const text = "https://clinic.boonai.cn/scribe-capture";
    const matrix = generateQrMatrix(text);
    expect(matrix.length).toBeGreaterThanOrEqual(21);
    expect(matrix.every((row) => row.length === matrix.length)).toBe(true);

    const svg = generateQrSvg(text, 180);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox="0 0 180 180"');
    expect(svg).toContain(
      '<rect width="180" height="180" fill="#ffffff" rx="8"/>',
    );
    expect(svg).toContain('<rect x="');
    expect(svg).toContain('fill="#061D22"');
  });

  it("handles URLs with parameters and different lengths", () => {
    const shortUrl = "https://clinic.boonai.cn/s";
    const longUrl =
      "https://clinic.boonai.cn/scribe-capture?encounterId=enc-00001&practitionerId=prac-00001";
    const shortMatrix = generateQrMatrix(shortUrl);
    const longMatrix = generateQrMatrix(longUrl);

    expect(shortMatrix.length).toBeGreaterThanOrEqual(21);
    expect(longMatrix.length).toBeGreaterThan(shortMatrix.length);

    const longSvg = generateQrSvg(longUrl, 200);
    expect(longSvg).toContain('viewBox="0 0 200 200"');
  });

  it("correctly embeds top-left finder pattern in matrix", () => {
    const matrix = generateQrMatrix("https://clinic.boonai.cn/scribe-capture");
    // Top-left 7x7 finder pattern check: row 0 should have 7 dark modules
    for (let c = 0; c < 7; c++) {
      expect(matrix[0]?.[c]).toBe(true);
      expect(matrix[6]?.[c]).toBe(true);
    }
    // Column 0 should have 7 dark modules
    for (let r = 0; r < 7; r++) {
      expect(matrix[r]?.[0]).toBe(true);
      expect(matrix[r]?.[6]).toBe(true);
    }
    // Inner 3x3 of finder pattern
    for (let r = 2; r <= 4; r++) {
      for (let c = 2; c <= 4; c++) {
        expect(matrix[r]?.[c]).toBe(true);
      }
    }
    // White ring around inner core
    expect(matrix[1]?.[1]).toBe(false);
    expect(matrix[1]?.[5]).toBe(false);
    expect(matrix[5]?.[1]).toBe(false);
    expect(matrix[5]?.[5]).toBe(false);
  });
});
