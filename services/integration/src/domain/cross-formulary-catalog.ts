import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";

export async function loadPublishedIngredientIndex(input: {
  tenantId: string;
  clinicId: string;
  repository: KnowledgeReferenceCatalogRepository;
}): Promise<{
  herbCodes: Set<string>;
  westernDrugCodes: Set<string>;
  tcmPatentCodes: Set<string>;
  formulaCodes: Set<string>;
}> {
  const herbCodes = new Set<string>();
  const westernDrugCodes = new Set<string>();
  const tcmPatentCodes = new Set<string>();
  const formulaCodes = new Set<string>();
  const releases = await input.repository.listReleases({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  for (const release of releases) {
    if (release.status !== "ACTIVE" || release.reviewStatus !== "APPROVED") {
      continue;
    }
    const scope = {
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      releaseId: release.id,
    };
    const [rows, drugs, formulas] = await Promise.all([
      input.repository.listIdentityRows({
        ...scope,
        reviewStatus: "APPROVED",
      }),
      input.repository.listDrugs(scope),
      input.repository.listFormulas(scope),
    ]);
    for (const row of rows) {
      if (row.kind === "herb" && row.code.trim()) {
        herbCodes.add(row.code);
        if (row.officialCode?.trim()) herbCodes.add(row.officialCode);
      }
      if (row.kind === "formula" && row.code.trim()) {
        formulaCodes.add(row.code);
      }
      if (row.kind === "drug" && row.code.trim()) {
        westernDrugCodes.add(row.code);
      }
    }
    for (const drug of drugs) {
      if (drug.reviewStatus !== "APPROVED") {
        continue;
      }
      if (drug.drugType === "TCM_PATENT") {
        tcmPatentCodes.add(drug.genericName);
        if (drug.nedlCode?.trim()) tcmPatentCodes.add(drug.nedlCode);
        westernDrugCodes.delete(drug.genericName);
        if (drug.nedlCode?.trim()) westernDrugCodes.delete(drug.nedlCode);
      } else {
        westernDrugCodes.add(drug.genericName);
        if (drug.nedlCode?.trim()) westernDrugCodes.add(drug.nedlCode);
      }
    }
    for (const formula of formulas) {
      if (formula.reviewStatus !== "APPROVED") {
        continue;
      }
      formulaCodes.add(formula.formulaCode);
    }
  }
  return { herbCodes, westernDrugCodes, tcmPatentCodes, formulaCodes };
}
