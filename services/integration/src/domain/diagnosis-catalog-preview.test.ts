import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hashCanonicalJson } from "./canonical-json-hash.js";
import {
  diagnosisCatalogPreviewSchema,
  validateDiagnosisCatalogPreview,
  type DiagnosisCatalogPreview,
} from "./diagnosis-catalog-preview.js";
import registry from "./diagnosis-source-registry.json" with { type: "json" };
import {
  assertDiagnosisCodingAllowed,
  diagnosisCodeCatalogForSystem,
} from "./diagnosis-code-catalog.js";
import {
  FHIR_ICD10_SYSTEM,
  unconfiguredClinicMedicalProfileView,
} from "./clinic-medical-profile.js";

describe("diagnosis draft preview contract", () => {
  it.each([null, undefined, [], {}, { entries: [], state: "ACTIVE" }])(
    "rejects invalid envelopes without exposing the input",
    (input) => {
      expect(validateDiagnosisCatalogPreview(input)).toEqual({
        ok: false,
        code: "DIAGNOSIS_PREVIEW_INVALID",
      });
    },
  );
  it("cannot change the existing formal catalog or sign a draft-only code", () => {
    expect(
      diagnosisCodeCatalogForSystem(FHIR_ICD10_SYSTEM).entries,
    ).toHaveLength(6);
    expect(() =>
      assertDiagnosisCodingAllowed({
        view: unconfiguredClinicMedicalProfileView,
        system: FHIR_ICD10_SYSTEM,
        code: "K04.0",
      }),
    ).toThrow(/当前受控现行目录/);
  });
});

// The official dictionary stays outside git. Missing source is SKIP, never proof.
const sourcePath = process.env.ACI0324_TEST_PREVIEW_PATH;
const actualSource = sourcePath ? describe : describe.skip;
actualSource(
  "actual full public workbook extract (not approved clinical data)",
  () => {
    function source(): DiagnosisCatalogPreview {
      return JSON.parse(
        readFileSync(sourcePath!, "utf8"),
      ) as DiagnosisCatalogPreview;
    }
    function reseal(preview: DiagnosisCatalogPreview): void {
      const { contentSha256: ignored, ...payload } = preview;
      void ignored;
      preview.contentSha256 = hashCanonicalJson(payload);
    }
    it("validates all rows while keeping warnings and formal use disabled", () => {
      const input = source();
      const result = validateDiagnosisCatalogPreview(input);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.code);
      expect(result.usableForFormalDiagnosis).toBe(false);
      expect(result.preview.entries).toHaveLength(37289);
      expect(result.preview.retirements).toHaveLength(218);
      expect(
        result.preview.entries.filter((row) => row.kind === "ADDITIONAL_ONLY"),
      ).toHaveLength(2581);
      expect(
        result.preview.entries.find((row) => row.mainCode === "K04.000"),
      ).toMatchObject({
        sourceRow: 15573,
        additionalCode: "",
        kind: "PRIMARY",
      });
      expect(
        result.preview.entries.find((row) => row.sourceRow === 1594),
      ).toMatchObject({ additionalCode: "J17.1* " });
      expect(result.preview.sourceWarnings).toHaveLength(2);
      expect(
        result.preview.retirements.find((row) => row.sourceRow === 217),
      ).toMatchObject({
        replacementMainCode: "",
        replacementAdditionalCode: "",
      });
      expect(input).toEqual(source());
    });
    it.each(["state", "currentness", "licenseStatus"] as const)(
      "rejects caller promotion via %s",
      (field) => {
        const input = source();
        (input as unknown as Record<string, unknown>)[field] = "APPROVED";
        expect(validateDiagnosisCatalogPreview(input)).toEqual({
          ok: false,
          code: "DIAGNOSIS_PREVIEW_INVALID",
        });
      },
    );
    it.each(["system", "version", "sha", "url", "extra"])(
      "rejects a false source claim: %s",
      (field) => {
        const input = source();
        if (field === "system") input.system = FHIR_ICD10_SYSTEM as never;
        if (field === "version")
          input.source.datasetVersion = "2.0-2022-summary";
        if (field === "sha") input.source.sourceSha256 = "0".repeat(64);
        if (field === "url") input.source.sourceUrl = "https://example.invalid";
        if (field === "extra")
          (input as unknown as Record<string, unknown>).current = true;
        expect(validateDiagnosisCatalogPreview(input).ok).toBe(false);
      },
    );
    it("rejects a missing row", () => {
      const input = source();
      input.entries.pop();
      expect(validateDiagnosisCatalogPreview(input)).toEqual({
        ok: false,
        code: "DIAGNOSIS_PREVIEW_COUNT_MISMATCH",
      });
    });
    it("rejects duplicate code pairs even when a caller rehashes", () => {
      const input = source();
      input.entries[1] = { ...input.entries[0]!, sourceRow: 3 };
      reseal(input);
      expect(validateDiagnosisCatalogPreview(input)).toEqual({
        ok: false,
        code: "DIAGNOSIS_PREVIEW_IDENTITY_CONFLICT",
      });
    });
    it("rejects a forged source row or reordered entries", () => {
      const input = source();
      input.entries[0]!.sourceRow = 99;
      expect(validateDiagnosisCatalogPreview(input)).toEqual({
        ok: false,
        code: "DIAGNOSIS_PREVIEW_IDENTITY_CONFLICT",
      });
    });
    it("rejects an active and retired identity conflict", () => {
      const input = source();
      input.retirements[0]!.mainCode = input.entries[0]!.mainCode;
      input.retirements[0]!.additionalCode = input.entries[0]!.additionalCode;
      expect(validateDiagnosisCatalogPreview(input)).toEqual({
        ok: false,
        code: "DIAGNOSIS_PREVIEW_IDENTITY_CONFLICT",
      });
    });
    it.each(["name", "additional-role", "warning", "replacement"])(
      "rejects rehashed semantic edits: %s",
      (field) => {
        const input = source();
        if (field === "name") input.entries[0]!.display = "forged name";
        if (field === "additional-role") {
          const row = input.entries.find(
            (entry) => entry.kind === "ADDITIONAL_ONLY",
          )!;
          row.mainCode = row.additionalCode;
          row.additionalCode = "";
          row.kind = "PRIMARY";
        }
        if (field === "warning") input.sourceWarnings = [];
        if (field === "replacement")
          input.retirements[215]!.replacementMainCode = "K04.000";
        reseal(input);
        expect(validateDiagnosisCatalogPreview(input).ok).toBe(false);
      },
    );
    it("rejects content mutation under the unchanged pinned digest", () => {
      const input = source();
      input.entries[0]!.display = "mutated";
      expect(input.contentSha256).toBe(registry.expectedPreviewContentSha256);
      expect(validateDiagnosisCatalogPreview(input)).toEqual({
        ok: false,
        code: "DIAGNOSIS_PREVIEW_HASH_MISMATCH",
      });
    });
    it("does not normalize classifications or whitespace in the shape contract", () => {
      const input = source();
      const parsed = diagnosisCatalogPreviewSchema.parse(input);
      expect(
        parsed.entries.find((row) => row.sourceRow === 1594)!.additionalCode,
      ).toBe("J17.1* ");
      expect(
        parsed.entries.find((row) => row.kind === "ADDITIONAL_ONLY")!.mainCode,
      ).toBe("");
    });
  },
);
