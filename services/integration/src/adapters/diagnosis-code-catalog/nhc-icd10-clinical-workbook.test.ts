import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import {
  parseNhcIcd10ClinicalWorkbook,
  buildSyntheticNhcIcd10Workbook,
} from "./nhc-icd10-clinical-workbook.js";
import { rankDiagnosisCodeMatches } from "../../domain/diagnosis-code-catalog.js";
import { ingestDiagnosisCodeWorkbook } from "../../application/diagnosis-code-catalog-application.js";
import { InMemoryDiagnosisCodeCatalogRepository } from "../construction/in-memory-diagnosis-code-catalog-repository.js";

const officialWorkbook =
  "C:\\Temp\\icd-clinical-inspect\\门（急）诊诊疗信息页数据报告相关资料包(医院）\\疾病分类与代码国家临床版2.0（2022汇总版）.xlsx";

describe("NHC ICD-10 clinical workbook parser", () => {
  it("reads the official two-column sheet from a synthetic workbook", () => {
    const buffer = buildSyntheticNhcIcd10Workbook([
      { code: "I25.103", display: "冠状动脉粥样硬化性心脏病" },
      { code: "I11.900", display: "高血压性心脏病" },
      { code: "M10.900", display: "痛风" },
    ]);
    expect(parseNhcIcd10ClinicalWorkbook(buffer)).toEqual([
      { code: "I25.103", display: "冠状动脉粥样硬化性心脏病" },
      { code: "I11.900", display: "高血压性心脏病" },
      { code: "M10.900", display: "痛风" },
    ]);
  });

  it("rejects duplicate codes", () => {
    const duplicates = buildSyntheticNhcIcd10Workbook([
      { code: "M10.900", display: "痛风" },
      { code: "M10.900", display: "痛风重复" },
    ]);
    expect(() => parseNhcIcd10ClinicalWorkbook(duplicates)).toThrow(
      /重复编码/,
    );
  });

  it("ranks exact code ahead of name contains, without clinical likelihood", () => {
    const ranked = rankDiagnosisCodeMatches(
      [
        { code: "I25.103", display: "冠状动脉粥样硬化性心脏病" },
        { code: "I11.900", display: "高血压性心脏病" },
        { code: "I10.X09", display: "原发性高血压" },
      ],
      "心脏病",
    );
    expect(ranked.map((item) => item.code)).toEqual(["I11.900", "I25.103"]);
  });

  it("parses the official 2022 summary workbook when the operator file is present", () => {
    if (!existsSync(officialWorkbook)) {
      return;
    }
    const items = parseNhcIcd10ClinicalWorkbook(
      readFileSync(officialWorkbook),
    );
    expect(items.length).toBeGreaterThan(35000);
    expect(items.some((item) => item.code === "J06.900")).toBe(true);
    expect(
      items.filter((item) => item.display.includes("心脏病")).length,
    ).toBeGreaterThan(20);
  });

  it("ingests and activates the official 2022 workbook into the catalog", async () => {
    if (!existsSync(officialWorkbook)) {
      return;
    }
    const catalog = new InMemoryDiagnosisCodeCatalogRepository();
    const release = await ingestDiagnosisCodeWorkbook({
      repository: catalog,
      workbook: readFileSync(officialWorkbook),
      sourceFilename: "疾病分类与代码国家临床版2.0（2022汇总版）.xlsx",
      actorId: "cursor@host",
      correlationId: "icd-import-2022",
      versionLabel: "2.0-2022-summary",
    });
    expect(release.status).toBe("STAGED");
    expect(release.rowCount).toBeGreaterThan(35000);
    const activated = await catalog.activate({
      releaseId: release.id,
      actorId: "cursor@host",
      at: "2026-09-16T12:00:00.000Z",
      correlationId: "icd-import-2022",
    });
    expect(activated.status).toBe("ACTIVE");
    const hits = await catalog.searchActive("心脏病");
    expect(hits.availability).toBe("READY");
    expect(hits.items.some((item) => item.display.includes("心脏病"))).toBe(
      true,
    );
    const exact = await catalog.searchActive("I25.103");
    expect(exact.items.some((item) => item.code === "I25.103")).toBe(true);
  });
});
