import { describe, expect, it } from "vitest";
import { KnowledgeBasedMedicationCandidateProposer } from "./knowledge-based-medication-candidate-proposer.js";
import {
  bindCatalogToProposedCandidate,
  medicationInstructionStructuredContentSha256,
} from "../../domain/medication-candidates.js";
import type { ConditionDto } from "../../domain/clinical-history.js";
import type { DrugCatalogItem } from "../../domain/drug-catalog.js";
import type { StructuredDrugInstruction } from "../../domain/knowledge-drug-instruction.js";
import type {
  KnowledgeHerbRecord,
  KnowledgeTcmFormulaRecord,
} from "../../domain/knowledge-tcm-ingestion.js";
import type {
  KnowledgeEvidencePackItem,
  KnowledgeRetrievalResult,
} from "../../domain/knowledge-retrieval.js";

const proposer = new KnowledgeBasedMedicationCandidateProposer();

function diagnosis(input?: {
  id?: string;
  system?: string;
  code?: string;
  display?: string;
}): ConditionDto {
  return {
    id: input?.id ?? "cond-1",
    version: "1",
    encounterId: "enc-1",
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    code: [
      {
        system: input?.system ?? "http://hl7.org/fhir/sid/icd-10",
        code: input?.code ?? "J06.9",
        display: input?.display ?? "急性上呼吸道感染",
      },
    ],
  };
}

function identityEvidence(): KnowledgeEvidencePackItem {
  return {
    evidenceId: "identity-amox",
    chunkId: "identity-amox:identity",
    knowledgeDomain: "KB-DRUG-OFFICIAL",
    sourceType: "OFFICIAL",
    title: "阿莫西林",
    version: "v1",
    displayLabel: "阿莫西林",
    snippet: "阿莫西林（AMOXICILLIN）",
    code: "AMOXICILLIN",
    identityKind: "drug",
    releaseId: "rel-identity",
    contentSha256: "a".repeat(64),
    originalSource: "身份",
    keywordScore: 1,
    vectorScore: null,
    weightedScore: 1,
    isL4Candidate: false,
    assistanceOnly: true,
  };
}

function retrieval(
  items: KnowledgeEvidencePackItem[],
  state: KnowledgeRetrievalResult["state"] = "ready",
): KnowledgeRetrievalResult {
  return {
    state,
    profile: { profileId: "prof-1", name: "默认" },
    items,
    abstention:
      state === "ready"
        ? null
        : { code: "INSUFFICIENT_EVIDENCE", message: "不足" },
    retrievalMode: "KEYWORD_ONLY",
    embedding: { available: false, model: null, syntheticTestOnly: false },
    isPatientRecord: false,
    isL4: false,
    assistanceOnly: true,
  };
}

function instruction(
  overrides: Partial<StructuredDrugInstruction> = {},
): StructuredDrugInstruction {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    releaseId: "22222222-2222-4222-8222-222222222222",
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    drugCode: "AMOXICILLIN",
    genericName: "阿莫西林",
    dosageForm: "胶囊",
    strength: "500mg",
    indications: [{ text: "急性上呼吸道感染", icd10Code: "J06.9" }],
    contraindications: [{ text: "青霉素过敏" }],
    adultDosage: {
      doseAmount: "500",
      doseUnit: "mg",
      route: "oral",
      frequency: "tid",
    },
    sourceName: "官方说明书",
    versionLabel: "2024",
    reviewStatus: "APPROVED",
    ...overrides,
  };
}

function catalog(overrides: Partial<DrugCatalogItem> = {}): DrugCatalogItem {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    name: "阿莫西林胶囊",
    genericName: "阿莫西林",
    clinicalCode: "AMOXICILLIN",
    dosageForm: "胶囊",
    specification: "500mg",
    baseStockUnit: "capsule",
    status: "ACTIVE",
    sourceSystem: "LOCAL_MVP",
    createdAt: "2026-09-17T00:00:00.000Z",
    updatedAt: "2026-09-17T00:00:00.000Z",
    ...overrides,
  };
}

function herbRecord(
  overrides: Partial<KnowledgeHerbRecord> = {},
): KnowledgeHerbRecord {
  return {
    id: "herb-1",
    releaseId: "rel-tcm-1",
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    drugType: "TCM_HERB",
    genericName: "黄芪",
    pinyin: "huangqi",
    aliases: ["黄耆"],
    nedlCode: "HERB-HQ",
    tcmCategory: "补虚药",
    tcmNature: "微温",
    tcmFlavor: ["甘"],
    tcmMeridians: ["肺", "脾"],
    tcmToxicity: "无毒",
    dataSource: "OFFICIAL_PUBLIC_NOTICE",
    indications: "气虚乏力",
    tcmPattern: "气虚证",
    dosageForm: "饮片",
    strength: "原药材",
    sourceLocator: "fixture-locator",
    reviewStatus: "APPROVED",
    isPatientRecord: false,
    ...overrides,
  };
}

function formulaRecord(
  overrides: Partial<KnowledgeTcmFormulaRecord> = {},
): KnowledgeTcmFormulaRecord {
  return {
    id: "formula-1",
    releaseId: "rel-tcm-1",
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    formulaCode: "DANGGUI-BUXUE",
    formulaName: "当归补血汤",
    formulaPinyin: "danggui buxue tang",
    aliases: ["当归补血汤"],
    sourceType: "OFFICIAL",
    sourceBook: "fixture-official-formula",
    sourceChapter: "fixture-row",
    composition: [
      { herbCode: "huangqi", role: "JUN", amountG: "6", processing: "RAW" },
      {
        herbCode: "danggui",
        role: "CHEN",
        amountG: "3",
        processing: "PREPARED",
      },
    ],
    functions: "补气生血",
    indications: "血虚发热证",
    tcmPattern: "血虚发热",
    copyrightStatus: "OFFICIAL_PUBLIC_NOTICE",
    reviewStatus: "APPROVED",
    ...overrides,
  };
}

async function propose(input: {
  diagnoses?: ConditionDto[];
  items?: KnowledgeEvidencePackItem[];
  state?: KnowledgeRetrievalResult["state"];
  instructions?: StructuredDrugInstruction[];
  catalogItems?: DrugCatalogItem[];
  herbs?: KnowledgeHerbRecord[];
  formulas?: KnowledgeTcmFormulaRecord[];
  clinicId?: string;
}) {
  return proposer.propose({
    tenantId: "tenant-a",
    clinicId: input.clinicId ?? "clinic-a",
    encounterId: "enc-1",
    diagnoses: input.diagnoses ?? [diagnosis()],
    evidence: retrieval(input.items ?? [identityEvidence()], input.state),
    catalogItems: input.catalogItems ?? [],
    reviewedInstructions: input.instructions ?? [],
    reviewedHerbs: input.herbs ?? [],
    reviewedFormulas: input.formulas ?? [],
  });
}

describe("KnowledgeBasedMedicationCandidateProposer", () => {
  it("proposes from an approved same-clinic instruction ICD, not from the identity snippet", async () => {
    const reviewed = instruction({
      sourceFileSha256: "f1".repeat(32),
      sourceUrl: "https://fixture.example.test/assumed-reviewed",
      reviewedBy: "unit-fixture-independent-reviewer",
      reviewedAt: "2026-09-19T01:00:00.000Z",
    });
    const result = await propose({
      instructions: [reviewed],
      catalogItems: [catalog()],
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      kind: "WESTERN_DRUG",
      code: "AMOXICILLIN",
      catalogItemId: "33333333-3333-4333-8333-333333333333",
    });
    expect(result[0]?.evidence[0]?.evidenceId).toBe(
      "instruction:11111111-1111-4111-8111-111111111111",
    );
    expect(result[0]?.evidence[0]?.sourceFileSha256).toBe("f1".repeat(32));
    expect(result[0]?.evidence[0]?.contentSha256).toBe(
      medicationInstructionStructuredContentSha256(reviewed),
    );
    expect(result[0]?.evidence[0]?.contentSha256).not.toBe("f1".repeat(32));
  });

  it("does not treat an identity snippet that contains the diagnosis or an ICD as an indication", async () => {
    const deceptive = identityEvidence();
    deceptive.snippet = "急性上呼吸道感染 J06.9 阿莫西林（AMOXICILLIN）";
    deceptive.title = "";
    const result = await propose({ items: [deceptive] });
    expect(result).toEqual([]);
  });

  it("does not propose when retrieval is insufficient and no reviewed instruction matches", async () => {
    const deceptive = identityEvidence();
    deceptive.knowledgeDomain = "KB-SYNTHETIC-TEST";
    deceptive.snippet = "急性上呼吸道感染 J06.9";
    const result = await propose({
      items: [deceptive],
      state: "insufficient",
    });
    expect(result).toEqual([]);
  });

  it.each(["empty", "insufficient"] as const)(
    "abstains from approved instructions when retrieval is %s",
    async (state) => {
      const result = await propose({
        state,
        items: [identityEvidence()],
        instructions: [instruction()],
      });
      expect(result).toEqual([]);
    },
  );

  it.each(["SYNTHETIC_TEST_ONLY", "INTERNAL"])(
    "abstains when ready retrieval has only %s evidence",
    async (sourceType) => {
      const evidence = identityEvidence();
      evidence.sourceType = sourceType;
      const result = await propose({
        items: [evidence],
        instructions: [instruction()],
      });
      expect(result).toEqual([]);
    },
  );

  it("rejects another clinic, a draft instruction, and a SNOMED coding", async () => {
    expect(
      await propose({
        instructions: [instruction({ clinicId: "clinic-b" })],
      }),
    ).toEqual([]);
    expect(
      await propose({
        instructions: [instruction({ reviewStatus: "DRAFT" })],
      }),
    ).toEqual([]);
    expect(
      await propose({
        diagnoses: [diagnosis({ system: "http://snomed.info/sct" })],
        instructions: [instruction()],
      }),
    ).toEqual([]);
  });

  it("aligns text-only indications and does not rescue a conflicting coded indication", async () => {
    const textOnly = await propose({
      instructions: [
        instruction({
          indications: [{ text: "用于急性上呼吸道感染" }],
        }),
      ],
    });
    expect(textOnly).toHaveLength(1);
    const conflicting = await propose({
      instructions: [
        instruction({
          indications: [{ text: "急性上呼吸道感染", icd10Code: "E11" }],
        }),
      ],
    });
    expect(conflicting).toEqual([]);
  });

  it("does not propose herbs or formulas from identity text", async () => {
    const formula = identityEvidence();
    formula.identityKind = "formula";
    formula.title = "急性上呼吸道感染方";
    formula.snippet = "主治急性上呼吸道感染";
    formula.code = "CLINIC-COLD";
    const herb = identityEvidence();
    herb.identityKind = "herb";
    herb.title = "";
    herb.snippet = "急性上呼吸道感染";
    herb.code = "gancao";
    const result = await propose({ items: [formula, herb] });
    expect(result).toEqual([]);
  });

  it("leaves same-name different-strength catalog items unbound", () => {
    const candidate = {
      candidateId: "l4:instruction:1",
      kind: "WESTERN_DRUG" as const,
      code: "AMOXICILLIN",
      displayName: "阿莫西林",
      evidence: [],
    };
    const ambiguous = bindCatalogToProposedCandidate({
      candidate,
      catalogItems: [
        catalog({
          id: "33333333-3333-4333-8333-333333333331",
          specification: "250mg",
        }),
        catalog({
          id: "33333333-3333-4333-8333-333333333332",
          specification: "500mg",
          clinicalCode: "AMOXICILLIN-500",
        }),
      ],
      product: {
        genericName: "阿莫西林",
        dosageForm: "胶囊",
        strength: "500mg",
      },
    });
    expect(ambiguous.catalogItemId).toBeUndefined();
    const unique = bindCatalogToProposedCandidate({
      candidate,
      catalogItems: [catalog()],
      product: {
        genericName: "阿莫西林",
        dosageForm: "胶囊",
        strength: "500mg",
      },
    });
    expect(unique.catalogItemId).toBe("33333333-3333-4333-8333-333333333333");
  });
  it("proposes TCM_HERB when approved same-clinic herb indications match diagnosis", async () => {
    const result = await propose({
      diagnoses: [diagnosis({ display: "气虚乏力" })],
      herbs: [herbRecord()],
      catalogItems: [
        catalog({
          id: "herb-cat-1",
          name: "黄芪饮片",
          genericName: "黄芪",
          clinicalCode: "HERB-HQ",
          dosageForm: "饮片",
          specification: "原药材",
        }),
      ],
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      kind: "TCM_HERB",
      code: "HERB-HQ",
      displayName: "黄芪",
      catalogItemId: "herb-cat-1",
    });
    expect(result[0]?.evidence[0]?.evidenceId).toBe("herb:herb-1");
  });

  it("does not propose a synthetic herb even when its indication text matches", async () => {
    const result = await propose({
      diagnoses: [diagnosis({ display: "气虚乏力" })],
      herbs: [herbRecord({ dataSource: "TCM_DB_SYNTHETIC" })],
    });
    expect(result).toEqual([]);
  });

  it("proposes TCM_FORMULA when approved same-clinic formula indications match diagnosis", async () => {
    const result = await propose({
      diagnoses: [diagnosis({ display: "血虚发热" })],
      formulas: [formulaRecord()],
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      kind: "TCM_FORMULA",
      code: "DANGGUI-BUXUE",
      displayName: "当归补血汤",
    });
    expect(result[0]?.evidence[0]?.evidenceId).toBe("formula:formula-1");
  });

  it("proposes three categories simultaneously when diagnoses match Western, Herb, and Formula", async () => {
    const result = await propose({
      diagnoses: [
        diagnosis({ code: "J06.9", display: "急性上呼吸道感染" }),
        diagnosis({ id: "cond-2", code: "Z00.0", display: "气虚乏力" }),
        diagnosis({ id: "cond-3", code: "Z00.1", display: "血虚发热" }),
      ],
      instructions: [instruction()],
      herbs: [herbRecord()],
      formulas: [formulaRecord()],
    });
    expect(result).toHaveLength(3);
    const kinds = result.map((r) => r.kind);
    expect(kinds).toContain("WESTERN_DRUG");
    expect(kinds).toContain("TCM_HERB");
    expect(kinds).toContain("TCM_FORMULA");
  });

  it("abstains from herb or formula with unapproved review status or different clinic", async () => {
    expect(
      await propose({
        diagnoses: [diagnosis({ display: "气虚乏力" })],
        herbs: [herbRecord({ reviewStatus: "DRAFT" })],
      }),
    ).toEqual([]);
    expect(
      await propose({
        diagnoses: [diagnosis({ display: "气虚乏力" })],
        herbs: [herbRecord({ clinicId: "clinic-other" })],
      }),
    ).toEqual([]);
    expect(
      await propose({
        diagnoses: [diagnosis({ display: "血虚发热" })],
        formulas: [formulaRecord({ reviewStatus: "DRAFT" })],
      }),
    ).toEqual([]);
    expect(
      await propose({
        diagnoses: [diagnosis({ display: "血虚发热" })],
        formulas: [formulaRecord({ clinicId: "clinic-other" })],
      }),
    ).toEqual([]);
  });

  it("abstains from formula when indications are null or empty", async () => {
    expect(
      await propose({
        diagnoses: [diagnosis({ display: "血虚发热" })],
        formulas: [formulaRecord({ indications: null })],
      }),
    ).toEqual([]);
    expect(
      await propose({
        diagnoses: [diagnosis({ display: "血虚发热" })],
        formulas: [formulaRecord({ indications: "   " })],
      }),
    ).toEqual([]);
  });
});
