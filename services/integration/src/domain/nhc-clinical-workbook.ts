// Reused from 8a5333bc4d2c3edbfc97c3e68c3d0d9022a8449c; source text is preserved, not normalized.
export const nhcIcd10ClinicalWorkbookSheetName = "2.0（2022汇总版）";
export interface DiagnosisCodeItem {
  code: string;
  display: string;
  sourceRow?: number;
}
const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.xX+*/]{0,62}$/u;

export function normalizeDiagnosisCode(code: string): string {
  return code.trim().toUpperCase();
}

export function parseDiagnosisCodeRow(input: {
  code: string;
  display: string;
}): DiagnosisCodeItem {
  const code = input.code;
  const display = input.display;
  if (!CODE_PATTERN.test(code.trim())) {
    throw new Error("DIAGNOSIS_CODE_INVALID");
  }
  if (!display.trim() || display.includes("\0") || display.length > 512) {
    throw new Error("DIAGNOSIS_DISPLAY_INVALID");
  }
  return { code, display };
}

export function rankDiagnosisCodeMatches(
  items: readonly DiagnosisCodeItem[],
  query: string,
  limit = 20,
): DiagnosisCodeItem[] {
  const raw = query.trim();
  if (raw.length < 1) return [];
  const needle = raw.toLowerCase();
  const codeNeedle = normalizeDiagnosisCode(raw).toLowerCase();

  return items
    .map((item) => {
      const code = item.code.toLowerCase();
      const display = item.display.toLowerCase();
      let rank = 99;
      if (code === codeNeedle) rank = 0;
      else if (code.startsWith(codeNeedle)) rank = 1;
      else if (item.display === raw) rank = 2;
      else if (display.includes(needle) || code.includes(needle)) rank = 3;
      else return undefined;
      return { item, rank };
    })
    .filter((row): row is { item: DiagnosisCodeItem; rank: number } =>
      Boolean(row),
    )
    .sort((left, right) => {
      if (left.rank !== right.rank) return left.rank - right.rank;
      if (left.item.display.length !== right.item.display.length) {
        return left.item.display.length - right.item.display.length;
      }
      return left.item.code.localeCompare(right.item.code);
    })
    .slice(0, limit)
    .map((row) => row.item);
}
