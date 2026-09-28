import { describe, expect, it } from "vitest";
import { KnowledgeBasedMedicationCandidateProposer } from "./knowledge-based-medication-candidate-proposer.js";
import { bindCatalogToProposedCandidate } from "../../domain/medication-candidates.js";
import type { ConditionDto } from "../../domain/clinical-history.js";
import type { DrugCatalogItem } from "../../domain/drug-catalog.js";
import type { StructuredDrugInstruction } from "../../domain/knowledge-drug-instruction.js";
import type {
  KnowledgeEvidencePackItem,
  KnowledgeRetrievalResult,
} from "../../domain/knowledge-retrieval.js";

const proposer = new KnowledgeBasedMedicationCandidateProposer();

function diagnosis(input?: {
  system?: string;
  code?: string;
  display?: string;
}): ConditionDto {
  return {
    id: "cond-1",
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

async function propose(input: {
  diagnoses?: ConditionDto[];
  items?: KnowledgeEvidencePackItem[];
  state?: KnowledgeRetrievalResult["state"];
  instructions?: StructuredDrugInstruction[];
  catalogItems?: DrugCatalogItem[];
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
  });
}

describe("KnowledgeBasedMedicationCandidateProposer", () => {
  it("proposes from an approved same-clinic instruction ICD, not from the identity snippet", async () => {
    const result = await propose({
      instructions: [instruction()],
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
});
