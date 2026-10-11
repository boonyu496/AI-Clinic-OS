import { createHash } from "node:crypto";
import { hashCanonicalJson } from "../../domain/canonical-json-hash.js";
import registry from "../../domain/diagnosis-source-registry-2022.json" with { type: "json" };
import type { DiagnosisCatalogPreview } from "../../domain/diagnosis-catalog-preview.js";
import { parseNhcIcd10ClinicalWorkbook } from "./nhc-icd10-clinical-workbook.js";

/** Only the exact recovered original may enter this operator-only DRAFT path. */
export function buildNhc2022Preview(raw: Buffer): DiagnosisCatalogPreview {
  if (raw.length > 16 * 1024 * 1024)
    throw new Error("DIAGNOSIS_SOURCE_TOO_LARGE");
  if (createHash("sha256").update(raw).digest("hex") !== registry.sourceSha256)
    throw new Error("DIAGNOSIS_SOURCE_HASH_MISMATCH");
  const items = parseNhcIcd10ClinicalWorkbook(raw);
  if (items.length !== registry.expectedRows)
    throw new Error("DIAGNOSIS_SOURCE_COUNT_MISMATCH");
  const payload = {
    schemaVersion: "diagnosis-preview-v1" as const,
    generatedBy:
      "services/integration/src/scripts/preview-nhc-2022-catalog.ts" as const,
    system: "urn:ai-clinic:nhc-icd10-clinical:2.0" as const,
    state: "DRAFT" as const,
    currentness: "UNVERIFIED" as const,
    licenseStatus: "PENDING_REVIEW" as const,
    source: {
      registryId: registry.registryId,
      datasetVersion: registry.datasetVersion,
      publicationDate: null,
      sourceUrl: registry.sourceUrl,
      sourceSha256: registry.sourceSha256,
    },
    entries: items.map((item) => ({
      kind: "PRIMARY" as const,
      mainCode: item.code,
      additionalCode: "",
      display: item.display,
      sourceRow: item.sourceRow!,
    })),
    // This workbook supplies no retirement mapping; do not invent one.
    retirements: [],
    sourceWarnings: items
      .filter((item) => item.code !== item.code.trim())
      .map((item) => ({
        sheet: "2.0（2022汇总版）" as const,
        sourceRow: item.sourceRow!,
        field: "mainCode" as const,
        code: "SOURCE_CODE_WHITESPACE" as const,
      })),
  };
  return { ...payload, contentSha256: hashCanonicalJson(payload) };
}
