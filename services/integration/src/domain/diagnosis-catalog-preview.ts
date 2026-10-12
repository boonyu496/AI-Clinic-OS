import { z } from "zod";
import { hashCanonicalJson } from "./canonical-json-hash.js";
import registry from "./diagnosis-source-registry.json" with { type: "json" };
import registry2022 from "./diagnosis-source-registry-2022.json" with { type: "json" };

const source2022 = z
  .object({
    registryId: z.literal(registry2022.registryId),
    datasetVersion: z.literal(registry2022.datasetVersion),
    publicationDate: z.null(),
    sourceUrl: z.literal(registry2022.sourceUrl),
    sourceSha256: z.literal(registry2022.sourceSha256),
  })
  .strict();

const cell = z
  .string()
  .max(1000)
  .refine((value) => !value.includes("\0"));
const code = cell.refine(
  (value) => !value.trim().toUpperCase().startsWith("SYN-"),
);
const rowNumber = z.number().int().min(2).max(50001);
const entry = z
  .object({
    kind: z.enum(["PRIMARY", "PRIMARY_WITH_ADDITIONAL", "ADDITIONAL_ONLY"]),
    mainCode: code,
    additionalCode: code,
    display: cell.refine((value) => value.trim().length > 0),
    sourceRow: rowNumber,
  })
  .strict()
  .refine((value) => {
    if (!value.mainCode.trim())
      return value.kind === "ADDITIONAL_ONLY" && !!value.additionalCode.trim();
    return (
      value.kind ===
      (value.additionalCode ? "PRIMARY_WITH_ADDITIONAL" : "PRIMARY")
    );
  });

export const diagnosisCatalogPreviewSchema = z
  .object({
    schemaVersion: z.literal("diagnosis-preview-v1"),
    generatedBy: z.enum([
      "tools/knowledge-ingestion/scripts/parse_diagnosis_catalog.py",
      "services/integration/src/scripts/preview-nhc-2022-catalog.ts",
    ]),
    system: z.literal("urn:ai-clinic:nhc-icd10-clinical:2.0"),
    state: z.literal("DRAFT"),
    currentness: z.literal("UNVERIFIED"),
    licenseStatus: z.literal("PENDING_REVIEW"),
    source: z.union([
      z
        .object({
          registryId: z.literal(registry.registryId),
          datasetVersion: z.literal(registry.datasetVersion),
          publicationDate: z.literal(registry.publicationDate),
          sourceUrl: z.literal(registry.sourceUrl),
          sourceSha256: z.literal(registry.sourceSha256),
        })
        .strict(),
      source2022,
    ]),
    entries: z.array(entry).min(1).max(50000),
    retirements: z
      .array(
        z
          .object({
            mainCode: code,
            additionalCode: code,
            display: cell,
            reason: cell,
            replacementMainCode: code,
            replacementAdditionalCode: code,
            replacementDisplay: cell,
            sourceRow: rowNumber,
          })
          .strict(),
      )
      .max(50000),
    sourceWarnings: z
      .array(
        z
          .object({
            sheet: z.enum(["2.0", "停用", "2.0（2022汇总版）"]),
            sourceRow: rowNumber,
            field: z.enum([
              "mainCode",
              "additionalCode",
              "replacementMainCode",
            ]),
            code: z.enum([
              "SOURCE_CODE_WHITESPACE",
              "SOURCE_REPLACEMENT_UNSPECIFIED",
            ]),
          })
          .strict(),
      )
      .max(50000),
    contentSha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();

export type DiagnosisCatalogPreview = z.infer<
  typeof diagnosisCatalogPreviewSchema
>;

export type DiagnosisCatalogPreviewValidation =
  | {
      ok: true;
      preview: DiagnosisCatalogPreview;
      usableForFormalDiagnosis: false;
    }
  | {
      ok: false;
      code:
        | "DIAGNOSIS_PREVIEW_INVALID"
        | "DIAGNOSIS_PREVIEW_COUNT_MISMATCH"
        | "DIAGNOSIS_PREVIEW_IDENTITY_CONFLICT"
        | "DIAGNOSIS_PREVIEW_HASH_MISMATCH";
    };

function identity(value: { mainCode: string; additionalCode: string }): string {
  return JSON.stringify([value.mainCode, value.additionalCode]);
}

/** A pinned DRAFT extract contract, never a current DiagnosisCodeCatalog. */
export function validateDiagnosisCatalogPreview(
  input: unknown,
): DiagnosisCatalogPreviewValidation {
  const result = diagnosisCatalogPreviewSchema.safeParse(input);
  if (!result.success) return { ok: false, code: "DIAGNOSIS_PREVIEW_INVALID" };
  const preview = result.data;
  const pin =
    preview.source.registryId === registry2022.registryId
      ? registry2022
      : registry;
  const expectedGenerator =
    pin === registry2022
      ? "services/integration/src/scripts/preview-nhc-2022-catalog.ts"
      : "tools/knowledge-ingestion/scripts/parse_diagnosis_catalog.py";
  if (preview.generatedBy !== expectedGenerator)
    return { ok: false, code: "DIAGNOSIS_PREVIEW_INVALID" };
  const primaryCount = preview.entries.filter((row) => row.mainCode).length;
  if (
    preview.entries.length !== pin.expectedRows ||
    primaryCount !== pin.expectedPrimaryRows ||
    preview.entries.length - primaryCount !== pin.expectedAdditionalOnlyRows ||
    preview.retirements.length !== pin.expectedRetirementRows
  )
    return { ok: false, code: "DIAGNOSIS_PREVIEW_COUNT_MISMATCH" };
  const entries = new Set<string>();
  for (const [index, row] of preview.entries.entries()) {
    const key = identity(row);
    if (entries.has(key) || row.sourceRow !== index + 2)
      return { ok: false, code: "DIAGNOSIS_PREVIEW_IDENTITY_CONFLICT" };
    entries.add(key);
  }
  const retirements = new Set<string>();
  for (const [index, row] of preview.retirements.entries()) {
    const key = identity(row);
    if (
      (!row.mainCode && !row.additionalCode) ||
      entries.has(key) ||
      retirements.has(key) ||
      row.sourceRow !== index + 2
    )
      return { ok: false, code: "DIAGNOSIS_PREVIEW_IDENTITY_CONFLICT" };
    retirements.add(key);
  }
  const { contentSha256, ...payload } = preview;
  if (
    contentSha256 !== pin.expectedPreviewContentSha256 ||
    hashCanonicalJson(payload) !== contentSha256
  )
    return { ok: false, code: "DIAGNOSIS_PREVIEW_HASH_MISMATCH" };
  return { ok: true, preview, usableForFormalDiagnosis: false };
}
