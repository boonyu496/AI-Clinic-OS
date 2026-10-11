import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildNhc2022Preview } from "./nhc-2022-preview.js";
import { parseNhcIcd10ClinicalWorkbook } from "./nhc-icd10-clinical-workbook.js";
import {
  buildSyntheticNhcIcd10Workbook,
  buildStoredZip,
} from "./nhc-workbook.test-fixtures.js";
import { validateDiagnosisCatalogPreview } from "../../domain/diagnosis-catalog-preview.js";
import { hashCanonicalJson } from "../../domain/canonical-json-hash.js";
import { rankDiagnosisCodeMatches } from "../../domain/nhc-clinical-workbook.js";
import { diagnosisCodeCatalogForSystem } from "../../domain/diagnosis-code-catalog.js";
import { NHC_ICD10_CLINICAL_SYSTEM } from "../../domain/clinic-medical-profile.js";

describe("reused NHC workbook parser", () => {
  it("preserves original x, compound codes, whitespace, names and source rows", () => {
    const items = parseNhcIcd10ClinicalWorkbook(
      buildSyntheticNhcIcd10Workbook([
        { code: "A00.000x001", display: "古典生物型霍乱" },
        { code: "B06.801+J17.1* ", display: "源名称  双空格" },
      ]),
    );
    expect(items).toEqual([
      { code: "A00.000x001", display: "古典生物型霍乱", sourceRow: 2 },
      { code: "B06.801+J17.1* ", display: "源名称  双空格", sourceRow: 3 },
    ]);
    expect(rankDiagnosisCodeMatches(items, "a00.000X001")[0]?.code).toBe(
      "A00.000x001",
    );
  });
  it("rejects a missing named sheet rather than accepting the first sheet", () => {
    expect(() =>
      parseNhcIcd10ClinicalWorkbook(
        buildSyntheticNhcIcd10Workbook(
          [{ code: "K04.000", display: "牙髓炎" }],
          "2021",
        ),
      ),
    ).toThrow(/未找到工作表/);
  });
  it("rejects duplicate identities and empty diagnosis rows", () => {
    expect(() =>
      parseNhcIcd10ClinicalWorkbook(
        buildSyntheticNhcIcd10Workbook([
          { code: "K04.000", display: "牙髓炎" },
          { code: "K04.000", display: "另一个名称" },
        ]),
      ),
    ).toThrow(/重复编码/);
    expect(() =>
      parseNhcIcd10ClinicalWorkbook(
        buildSyntheticNhcIcd10Workbook([{ code: "", display: "" }]),
      ),
    ).toThrow(/无法识别/);
  });
  it("rejects missing relationships and discontinuous source row numbers", () => {
    const files = {
      "xl/workbook.xml":
        '<workbook><sheets><sheet name="2.0（2022汇总版）" r:id="rId1"/></sheets></workbook>',
      "xl/worksheets/sheet1.xml":
        '<worksheet><row r="1"><c t="inlineStr"><is><t>疾病诊断编码</t></is></c><c t="inlineStr"><is><t>疾病名称</t></is></c></row><row r="3"><c><v>K04.000</v></c><c><v>牙髓炎</v></c></row></worksheet>',
    };
    expect(() => parseNhcIcd10ClinicalWorkbook(buildStoredZip(files))).toThrow(
      /关系缺失/,
    );
    expect(() =>
      parseNhcIcd10ClinicalWorkbook(
        buildStoredZip({
          ...files,
          "xl/_rels/workbook.xml.rels":
            '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        }),
      ),
    ).toThrow(/行号不连续/);
  });
  it("rejects a synthetic workbook before invoking the pinned import path", () => {
    expect(() =>
      buildNhc2022Preview(
        buildSyntheticNhcIcd10Workbook([
          { code: "K04.000", display: "牙髓炎" },
        ]),
      ),
    ).toThrow("DIAGNOSIS_SOURCE_HASH_MISMATCH");
  });
  it("rejects oversized input before parsing", () => {
    expect(() =>
      buildNhc2022Preview(Buffer.alloc(16 * 1024 * 1024 + 1)),
    ).toThrow("DIAGNOSIS_SOURCE_TOO_LARGE");
  });
});

// Required in the controlled source check command; absent source is an explicit skip.
const sourcePath = process.env.ACI0365_TEST_WORKBOOK_PATH;
(sourcePath ? describe : describe.skip)("actual complete 2022 source", () => {
  function source() {
    return buildNhc2022Preview(readFileSync(sourcePath!));
  }
  it("validates 35867 exact rows and searchable full codes, keeping DRAFT", () => {
    const p = source();
    const result = validateDiagnosisCatalogPreview(p);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.code);
    expect(result.usableForFormalDiagnosis).toBe(false);
    expect(p.entries).toHaveLength(35867);
    expect(p.entries[1]?.mainCode).toBe("A00.000x001");
    expect(p.sourceWarnings).toEqual([
      {
        sheet: "2.0（2022汇总版）",
        sourceRow: 1594,
        field: "mainCode",
        code: "SOURCE_CODE_WHITESPACE",
      },
    ]);
    expect(p.entries.find((row) => row.mainCode === "K04.000")?.display).toBe(
      "牙髓炎",
    );
    const items = p.entries.map((row) => ({
      code: row.mainCode,
      display: row.display,
    }));
    expect(rankDiagnosisCodeMatches(items, "K04.000")[0]?.display).toBe(
      "牙髓炎",
    );
    expect(rankDiagnosisCodeMatches(items, "心脏病")).toHaveLength(20);
    expect(p.retirements).toEqual([]);
    expect(
      diagnosisCodeCatalogForSystem(NHC_ICD10_CLINICAL_SYSTEM).entries,
    ).toHaveLength(6);
  });
  it.each([
    "missing",
    "duplicate",
    "source-row",
    "name",
    "case",
    "version",
    "generator",
    "promotion",
  ])("rejects tampering even with a recomputed hash: %s", (change) => {
    const p = source();
    if (change === "missing") p.entries.pop();
    if (change === "duplicate")
      p.entries[1] = { ...p.entries[0]!, sourceRow: 3 };
    if (change === "source-row") p.entries[0]!.sourceRow = 99;
    if (change === "name") p.entries[0]!.display = "forged";
    if (change === "case")
      p.entries[1]!.mainCode = p.entries[1]!.mainCode.toUpperCase();
    if (change === "version") p.source.datasetVersion = "2021";
    if (change === "generator")
      p.generatedBy =
        "tools/knowledge-ingestion/scripts/parse_diagnosis_catalog.py";
    if (change === "promotion")
      (p as unknown as Record<string, unknown>).state = "ACTIVE";
    const { contentSha256: ignored, ...payload } = p;
    void ignored;
    p.contentSha256 = hashCanonicalJson(payload);
    expect(validateDiagnosisCatalogPreview(p).ok).toBe(false);
  });
  it("rejects a byte mutation of the original before any parser result", () => {
    const raw = readFileSync(sourcePath!);
    raw[raw.length - 1] = raw[raw.length - 1]! ^ 1;
    expect(() => buildNhc2022Preview(raw)).toThrow(
      "DIAGNOSIS_SOURCE_HASH_MISMATCH",
    );
  });
});
