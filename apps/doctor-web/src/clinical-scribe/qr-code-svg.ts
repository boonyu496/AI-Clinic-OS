/**
 * 零依赖轻量 QR Code SVG 生成器
 * 支持 Byte Mode，专用于手机采音端 (/scribe-capture) 扫码配对
 * 完全兼容 TypeScript noUncheckedIndexedAccess 严格模式
 */

const GF256_EXP = new Uint8Array(512);
const GF256_LOG = new Uint8Array(256);
(function initGf() {
  let value = 1;
  for (let i = 0; i < 255; i++) {
    GF256_EXP[i] = value;
    GF256_EXP[i + 255] = value;
    GF256_LOG[value] = i;
    value = (value << 1) ^ (value & 0x80 ? 0x11d : 0);
  }
})();

function gfMul(x: number, y: number): number {
  if (x === 0 || y === 0) return 0;
  const logX = GF256_LOG[x] ?? 0;
  const logY = GF256_LOG[y] ?? 0;
  return GF256_EXP[logX + logY] ?? 0;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    for (let j = 0; j < poly.length; j++) {
      const p = poly[j] ?? 0;
      const exp = GF256_EXP[i] ?? 0;
      next[j] = (next[j] ?? 0) ^ gfMul(p, exp);
      next[j + 1] = (next[j + 1] ?? 0) ^ p;
    }
    poly = next;
  }
  return poly;
}

function rsCompute(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const result = new Uint8Array(data.length + ecCount);
  result.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = result[i] ?? 0;
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        const g = gen[j] ?? 0;
        const cur = result[i + j] ?? 0;
        result[i + j] = cur ^ gfMul(g, coef);
      }
    }
  }
  return result.slice(data.length);
}

interface QrVersionSpec {
  version: number;
  total: number;
  data: number;
  ec: number;
  size: number;
}

const QR_VERSIONS: QrVersionSpec[] = [
  { version: 1, total: 26, data: 19, ec: 7, size: 21 },
  { version: 2, total: 44, data: 34, ec: 10, size: 25 },
  { version: 3, total: 70, data: 55, ec: 15, size: 29 },
  { version: 4, total: 100, data: 80, ec: 20, size: 33 },
  { version: 5, total: 134, data: 108, ec: 26, size: 37 },
  { version: 6, total: 172, data: 136, ec: 36, size: 41 },
];

export function generateQrMatrix(text: string): boolean[][] {
  const utf8Bytes = new TextEncoder().encode(text);
  const v =
    QR_VERSIONS.find((item) => item.data - 3 >= utf8Bytes.length) ??
    (QR_VERSIONS[QR_VERSIONS.length - 1] as QrVersionSpec);
  const totalDataBytes = v.data;

  const bits: number[] = [0, 1, 0, 0];
  const charCount = utf8Bytes.length;
  for (let i = 7; i >= 0; i--) bits.push((charCount >> i) & 1);
  for (const b of utf8Bytes) {
    for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
  }
  for (let i = 0; i < 4 && bits.length < totalDataBytes * 8; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | (bits[i + j] ?? 0);
    dataBytes.push(byte);
  }

  let padToggle = false;
  while (dataBytes.length < totalDataBytes) {
    dataBytes.push(padToggle ? 0x11 : 0xec);
    padToggle = !padToggle;
  }

  const ecBytes = rsCompute(new Uint8Array(dataBytes), v.ec);
  const allCodewords = [...dataBytes, ...ecBytes];

  const size = v.size;
  const matrix: Array<Array<boolean | null>> = Array.from(
    { length: size },
    () => Array.from({ length: size }, () => null),
  );

  function drawFinder(r: number, c: number) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
          const row = matrix[nr];
          if (!row) continue;
          if (dr === -1 || dr === 7 || dc === -1 || dc === 7) {
            row[nc] = false;
          } else if (dr === 0 || dr === 6 || dc === 0 || dc === 6) {
            row[nc] = true;
          } else if (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) {
            row[nc] = true;
          } else {
            row[nc] = false;
          }
        }
      }
    }
  }
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    const row6 = matrix[6];
    const rowI = matrix[i];
    if (row6) row6[i] = i % 2 === 0;
    if (rowI) rowI[6] = i % 2 === 0;
  }

  if (v.version >= 2) {
    const alignPos =
      v.version === 2
        ? [18]
        : v.version === 3
          ? [22]
          : v.version === 4
            ? [26]
            : v.version === 5
              ? [30]
              : [34];
    for (const r of alignPos) {
      for (const c of alignPos) {
        const row = matrix[r];
        if (row && row[c] === null) {
          for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
              const border = Math.max(Math.abs(dr), Math.abs(dc));
              const targetRow = matrix[r + dr];
              if (targetRow) targetRow[c + dc] = border !== 1;
            }
          }
        }
      }
    }
  }

  for (let i = 0; i < 9; i++) {
    const r8 = matrix[8];
    const rI = matrix[i];
    if (r8 && r8[i] === null) r8[i] = false;
    if (rI && rI[8] === null) rI[8] = false;
  }
  for (let i = size - 8; i < size; i++) {
    const r8 = matrix[8];
    const rI = matrix[i];
    if (r8 && r8[i] === null) r8[i] = false;
    if (rI && rI[8] === null) rI[8] = false;
  }
  const rDark = matrix[size - 8];
  if (rDark) rDark[8] = true;

  let bitIndex = 0;
  const totalBits = allCodewords.length * 8;
  let upward = true;

  for (let c = size - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    const rows = upward
      ? Array.from({ length: size }, (_, i) => size - 1 - i)
      : Array.from({ length: size }, (_, i) => i);

    for (const r of rows) {
      const row = matrix[r];
      if (!row) continue;
      for (const col of [c, c - 1]) {
        if (row[col] === null) {
          let bit = false;
          if (bitIndex < totalBits) {
            const byte = allCodewords[Math.floor(bitIndex / 8)] ?? 0;
            bit = ((byte >> (7 - (bitIndex % 8))) & 1) === 1;
            bitIndex++;
          }
          const mask = (r + col) % 2 === 0;
          row[col] = bit !== mask;
        }
      }
    }
    upward = !upward;
  }

  const formatBits = [1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0];
  const r8 = matrix[8];
  if (r8) {
    for (let i = 0; i < 6; i++) r8[i] = (formatBits[i] ?? 0) === 1;
    r8[7] = (formatBits[6] ?? 0) === 1;
    r8[8] = (formatBits[7] ?? 0) === 1;
    for (let i = 0; i < 8; i++)
      r8[size - 1 - i] = (formatBits[i] ?? 0) === 1;
  }
  const r7 = matrix[7];
  if (r7) r7[8] = (formatBits[8] ?? 0) === 1;
  for (let i = 9; i < 15; i++) {
    const row = matrix[14 - i];
    if (row) row[8] = (formatBits[i] ?? 0) === 1;
  }
  for (let i = 8; i < 15; i++) {
    const row = matrix[size - 15 + i];
    if (row) row[8] = (formatBits[i] ?? 0) === 1;
  }

  return matrix.map((row) => row.map((cell) => cell === true));
}

export function generateQrSvg(text: string, size = 180): string {
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const padding = 2;
  const total = n + padding * 2;
  const cellSize = size / total;

  let rects = "";
  for (let r = 0; r < n; r++) {
    const row = matrix[r];
    if (!row) continue;
    for (let c = 0; c < n; c++) {
      if (row[c]) {
        const x = (c + padding) * cellSize;
        const y = (r + padding) * cellSize;
        rects += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cellSize.toFixed(1)}" height="${cellSize.toFixed(1)}" fill="#061D22"/>`;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="#ffffff" rx="8"/>${rects}</svg>`;
}
