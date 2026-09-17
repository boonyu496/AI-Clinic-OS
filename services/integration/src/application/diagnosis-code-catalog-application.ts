import { createHash, randomUUID } from "node:crypto";
import { parseNhcIcd10ClinicalWorkbook } from "../adapters/diagnosis-code-catalog/nhc-icd10-clinical-workbook.js";
import {
  nhcIcd10ClinicalCodingSystem,
  nhcIcd10ClinicalPublisher,
  nhcIcd10ClinicalTitle,
  type DiagnosisCodeRelease,
} from "../domain/diagnosis-code-catalog.js";
import { AppError } from "../errors.js";
import type { DiagnosisCodeCatalogRepository } from "../ports/diagnosis-code-catalog-repository.js";

export async function ingestDiagnosisCodeWorkbook(input: {
  repository: DiagnosisCodeCatalogRepository;
  workbook: Buffer;
  sourceFilename: string;
  actorId: string;
  correlationId: string;
  versionLabel?: string;
  codingVersion?: string;
  now?: string;
}): Promise<DiagnosisCodeRelease> {
  let items;
  try {
    items = parseNhcIcd10ClinicalWorkbook(input.workbook);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      400,
      "DIAGNOSIS_WORKBOOK_INVALID",
      error instanceof Error ? error.message : "诊断编码工作簿无法解析。",
      false,
    );
  }
  return input.repository.importStaged({
    id: randomUUID(),
    publisher: nhcIcd10ClinicalPublisher,
    title: nhcIcd10ClinicalTitle,
    versionLabel: input.versionLabel?.trim() || "2.0-2022-summary",
    codingSystem: nhcIcd10ClinicalCodingSystem,
    codingVersion: input.codingVersion?.trim() || "2022-summary",
    sourceFilename: input.sourceFilename.trim(),
    contentSha256: createHash("sha256").update(input.workbook).digest("hex"),
    items,
    importedBy: input.actorId,
    importedAt: input.now ?? new Date().toISOString(),
    correlationId: input.correlationId,
  });
}
