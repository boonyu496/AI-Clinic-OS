import { saveReviewedInstructionTestFixture } from "./reviewed-instruction-test-fixture.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import { InMemoryMedicationCandidateAuditRepository } from "../adapters/medication-candidates/in-memory-medication-candidate-audit-repository.js";
import {
  InMemoryMedicationCandidateApplyReceiptRepository,
  InMemoryMedicationCandidateApplyWriter,
} from "../adapters/medication-candidates/in-memory-medication-candidate-apply-receipt-repository.js";
import { InMemoryMedicationCandidateRunRepository } from "../adapters/medication-candidates/in-memory-medication-candidate-run-repository.js";
import { createClinicP0CoreRulePack } from "../adapters/safety/clinic-p0-core-rule-pack.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ConditionDto } from "../domain/clinical-history.js";
import type { DrugCatalogItem } from "../domain/drug-catalog.js";
import type { ProposedMedicationCandidate } from "../domain/medication-candidates.js";
import {
  evaluatePrescriptionSignGate,
  prescriptionContentHash,
  prescriptionUiCopy,
  type PrescriptionDraft,
  type PrescriptionLineInput,
} from "../domain/prescription.js";
import { AppError } from "../errors.js";
import type { BillingProvider } from "../ports/billing-provider.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { ClinicalRecordAuditRepository } from "../ports/clinical-record-audit-repository.js";
import type { DispenseVerificationRepository } from "../ports/dispense-verification-repository.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { InventoryStatusReader } from "../ports/inventory-status-reader.js";
import type { MedicationCandidateProposer } from "../ports/medication-candidate-proposer.js";
import type {
  BindPrescriptionSafetyInput,
  DeclinePrescriptionDraftInput,
  FindPrescriptionDraftInput,
  PrescriptionDraftRepository,
  ReservePrescriptionSignInput,
  SavePrescriptionDraftInput,
  SignPrescriptionDraftInput,
} from "../ports/prescription-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { SafetyRulePackProvider } from "../ports/safety-rule-pack-provider.js";
import type { StockPostingRepository } from "../ports/stock-posting.js";

const apps: ReturnType<typeof buildApp>[] = [];
const TENANT = "tenant-a";
const CLINIC = "clinic-a";
const headers = {
  "x-tenant-id": TENANT,
  "x-clinic-id": CLINIC,
  "x-correlation-id": "corr-aci-0243",
};
const CATALOG_ID = "8faa5868-e2ad-4e1a-95b9-85c6f4e0c143";
const RELEASE_ID = "02430000-0243-4243-8243-000000000021";
const INSTRUCTION_ID = "02430000-0243-4243-8243-000000000031";
const ENCOUNTER_ID = "encounter-7";
const PATIENT_ID = "patient-7";

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

const manualLine: PrescriptionLineInput = {
  lineId: "line-1",
  catalogItemId: CATALOG_ID,
  drugCode: "PARACETAMOL",
  drugDisplayName: "对乙酰氨基酚",
  allergenCodes: [],
  doseAmount: "500",
  doseUnit: "mg",
  doseUnitLabel: "毫克",
  route: "oral",
  routeLabel: "口服",
  frequency: "tid",
  frequencyLabel: "每日三次",
  durationDays: "3",
  totalQuantity: "9",
  dispensingUnit: "tablet",
  dispensingUnitLabel: "片",
};

class MemoryPrescriptionDraftRepository implements PrescriptionDraftRepository {
  current: PrescriptionDraft | undefined;
  saveDraftCalls = 0;
  signDraftCalls = 0;
  private signIntentKey: string | undefined;

  private render(draft: PrescriptionDraft): PrescriptionDraft {
    return {
      ...draft,
      signGate: evaluatePrescriptionSignGate({
        status: draft.status,
        contentHash: draft.provenance.contentHash,
        lines: draft.lines,
        ...(draft.boundSafety ? { boundSafety: draft.boundSafety } : {}),
      }),
    };
  }

  async findDraft(
    input: FindPrescriptionDraftInput,
  ): Promise<PrescriptionDraft | undefined> {
    if (
      !this.current ||
      this.current.encounterId !== input.encounterId ||
      this.current.patientId !== input.patientId
    ) {
      return undefined;
    }
    return this.render(this.current);
  }

  async saveDraft(
    input: SavePrescriptionDraftInput,
  ): Promise<PrescriptionDraft> {
    this.assertMutable();
    this.saveDraftCalls += 1;
    if (this.current?.status === "SIGNED") {
      throw new AppError(
        409,
        "PRESCRIPTION_ALREADY_SIGNED",
        "已签署处方不能通过草稿保存修改。",
        false,
      );
    }
    const contentHash = prescriptionContentHash(input.draft.lines);
    const now = new Date().toISOString();
    const sourceType = input.draft.sourceType ?? "manual";
    this.current = {
      id: this.current?.id ?? randomUUID(),
      encounterId: input.encounterId,
      patientId: input.patientId,
      status: sourceType === "AI_GENERATED" ? "DRAFT_AI_GENERATED" : "DRAFT",
      version: (this.current?.version ?? 0) + 1,
      authorId: input.authorId,
      lines: input.draft.lines,
      provenance: {
        sourceType,
        authorId: input.authorId,
        contentHash,
        updatedAt: now,
        ...(sourceType === "AI_GENERATED"
          ? { originalAiSnapshotHash: contentHash }
          : {}),
      },
      uiCopy: prescriptionUiCopy,
      signGate: {
        allowed: false,
        code: "SAFETY_EVALUATION_MISSING_OR_STALE",
        message: "必须先对当前草稿版本完成安全检查。",
      },
      updatedAt: now,
    };
    return this.render(this.current);
  }

  async bindSafety(
    input: BindPrescriptionSafetyInput,
  ): Promise<PrescriptionDraft> {
    this.assertMutable();
    if (!this.current) {
      throw new AppError(
        404,
        "PRESCRIPTION_DRAFT_NOT_FOUND",
        "未找到当前接诊的处方草稿。",
        false,
      );
    }
    if (input.boundSafety.contentHash !== this.current.provenance.contentHash) {
      throw new AppError(
        409,
        "PRESCRIPTION_SAFETY_STALE",
        "安全检查必须针对当前草稿内容。",
        false,
      );
    }
    this.current = {
      ...this.current,
      boundSafety: input.boundSafety,
      updatedAt: new Date().toISOString(),
    };
    return this.render(this.current);
  }

  async reserveSign(input: ReservePrescriptionSignInput): Promise<void> {
    if (
      !this.current ||
      this.current.encounterId !== input.encounterId ||
      this.current.patientId !== input.patientId
    ) {
      throw new AppError(
        404,
        "PRESCRIPTION_DRAFT_NOT_FOUND",
        "未找到当前接诊的处方草稿。",
        false,
      );
    }
    if (this.current.status === "SIGNED") return;
    if (this.signIntentKey && this.signIntentKey !== input.idempotencyKey) {
      throw new AppError(
        409,
        "IDEMPOTENCY_KEY_REUSED",
        "同一处方已有不同的正式签署请求待对账。",
        false,
      );
    }
    if (
      input.expectedVersion !== this.current.version ||
      input.expectedContentHash !== this.current.provenance.contentHash
    ) {
      throw new AppError(
        409,
        "PRESCRIPTION_VERSION_CONFLICT",
        "处方或安全检查已变化，请刷新后重新审阅。",
        false,
      );
    }
    this.signIntentKey = input.idempotencyKey;
  }

  async signDraft(
    input: SignPrescriptionDraftInput,
  ): Promise<PrescriptionDraft> {
    this.signDraftCalls += 1;
    if (!this.current) {
      throw new AppError(
        404,
        "PRESCRIPTION_DRAFT_NOT_FOUND",
        "未找到当前接诊的处方草稿。",
        false,
      );
    }
    const gate = evaluatePrescriptionSignGate({
      status: this.current.status,
      contentHash: this.current.provenance.contentHash,
      lines: this.current.lines,
      ...(this.current.boundSafety
        ? { boundSafety: this.current.boundSafety }
        : {}),
      ...(input.sign.acknowledgmentCode
        ? { acknowledgmentCode: input.sign.acknowledgmentCode }
        : {}),
      ...(input.sign.acknowledgmentText
        ? { acknowledgmentText: input.sign.acknowledgmentText }
        : {}),
    });
    if (!gate.allowed) {
      throw new AppError(409, gate.code, gate.message, false);
    }
    if (this.signIntentKey !== input.idempotencyKey) {
      throw new AppError(
        409,
        "IDEMPOTENCY_KEY_REUSED",
        "签署请求与已预留的草稿不一致。",
        false,
      );
    }
    if (input.medicationRequestIds.length !== this.current.lines.length) {
      throw new AppError(
        502,
        "PRESCRIPTION_FORMAL_SYNC_INCOMPLETE",
        "正式处方未逐行完整对账，草稿保持待签状态。",
        true,
      );
    }
    const now = new Date().toISOString();
    this.current = {
      ...this.current,
      status: "SIGNED",
      signedAt: now,
      signedBy: input.actorId,
      medicationRequestIds: input.medicationRequestIds,
      updatedAt: now,
    };
    return this.render(this.current);
  }

  async declineDraft(
    input: DeclinePrescriptionDraftInput,
  ): Promise<PrescriptionDraft> {
    this.assertMutable();
    if (!this.current) {
      throw new AppError(
        404,
        "PRESCRIPTION_DRAFT_NOT_FOUND",
        "未找到当前接诊的处方草稿。",
        false,
      );
    }
    this.current = {
      ...this.current,
      status: "DECLINED",
      declineReasonCode: input.decline.reasonCode,
      ...(input.decline.reasonDetail
        ? { declineReasonDetail: input.decline.reasonDetail }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    return this.render(this.current);
  }

  private assertMutable(): void {
    if (this.signIntentKey) {
      throw new AppError(
        409,
        "PRESCRIPTION_SIGN_IN_PROGRESS",
        "正式处方签署尚未对账完成，请使用原操作键恢复。",
        false,
      );
    }
  }
}

function principalFor(
  role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
  scope = { tenantId: TENANT, clinicId: CLINIC },
): PrincipalResolver {
  return {
    resolve: vi.fn().mockResolvedValue({
      id: `${role.toLowerCase()}-1`,
      ...(role === "DOCTOR" ? { displayName: "合成测试医师" } : {}),
      roleAssignments: [{ role, ...scope, active: true }],
      clinicMemberships: [{ ...scope, active: true }],
      clinicalQualifications:
        role === "DOCTOR"
          ? [{ type: "PHYSICIAN", ...scope, active: true }]
          : role === "NURSE"
            ? [{ type: "REGISTERED_NURSE", ...scope, active: true }]
            : [],
    }),
  };
}

function condition(): ConditionDto {
  return {
    id: "cond-1",
    version: "1",
    encounterId: ENCOUNTER_ID,
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    code: [
      {
        system: "http://hl7.org/fhir/sid/icd-10",
        code: "J06.9",
        display: "急性上呼吸道感染",
      },
    ],
  };
}

function gateway(): ClinicalGateway {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn().mockResolvedValue([]),
    getPatientCandidate: vi.fn(),
    registerPatient: vi.fn(),
    startEncounter: vi.fn(),
    getEncounter: vi.fn().mockResolvedValue({
      id: ENCOUNTER_ID,
      patientId: PATIENT_ID,
      status: "in-progress",
      startedAt: "2026-09-19T00:00:00.000Z",
    }),
    getDoctorWorkspace: vi.fn().mockResolvedValue({
      patient: {
        id: PATIENT_ID,
        displayName: "合成患者",
        birthDate: "1990-01-15",
        identityConfirmation: "recorded",
      },
      currentEncounter: {
        id: ENCOUNTER_ID,
        patientId: PATIENT_ID,
        status: "in-progress",
        startedAt: "2026-09-19T00:00:00.000Z",
      },
      clinicId: CLINIC,
      history: [],
    }),
    syncFormalMedicationRequest: vi.fn().mockResolvedValue({
      medicationRequestIds: ["mr-aci0243"],
    }),
  };
}

function records(
  overrides: Partial<ClinicalRecordGateway> = {},
): ClinicalRecordGateway {
  return {
    assertPatientScope: vi.fn().mockResolvedValue(undefined),
    assertEncounterScope: vi.fn().mockResolvedValue({ patientId: PATIENT_ID }),
    assertCareRelationship: vi.fn().mockResolvedValue(undefined),
    listVitalSigns: vi.fn().mockResolvedValue([]),
    readVitalSign: vi.fn(),
    createVitalSign: vi.fn(),
    correctVitalSign: vi.fn(),
    listAllergies: vi.fn().mockResolvedValue([]),
    listConditions: vi.fn().mockResolvedValue([condition()]),
    listMedicationRequests: vi.fn().mockResolvedValue([]),
    listSafetyObservations: vi.fn().mockResolvedValue([]),
    createCondition: vi.fn(),
    readAllergy: vi.fn(),
    createAllergy: vi.fn(),
    verifyAllergy: vi.fn(),
    correctAllergy: vi.fn(),
    findVitalSignByIdempotencyReference: vi.fn(),
    findConditionByIdempotencyReference: vi.fn(),
    findAllergyByIdempotencyReference: vi.fn(),
    ...overrides,
  };
}

function catalogItem(): DrugCatalogItem {
  return {
    id: CATALOG_ID,
    name: "对乙酰氨基酚片",
    genericName: "对乙酰氨基酚",
    clinicalCode: "PARACETAMOL",
    baseStockUnit: "tablet",
    status: "ACTIVE",
    sourceSystem: "LOCAL_MVP",
    createdAt: "2026-09-19T00:00:00.000Z",
    updatedAt: "2026-09-19T00:00:00.000Z",
    doseProfile: {
      strengthAmount: "500",
      strengthUnit: "mg",
      dispensingUnit: "tablet",
    },
  };
}

function drugCatalogReader(
  item: DrugCatalogItem = catalogItem(),
): DrugCatalogReader {
  return {
    search: vi.fn().mockResolvedValue([item]),
    findById: vi.fn().mockResolvedValue(item),
  };
}

function safetyProvider(): SafetyRulePackProvider {
  const pack = createClinicP0CoreRulePack();
  return { getActivePack: vi.fn().mockResolvedValue(pack) };
}

function proposerOf(
  items: ProposedMedicationCandidate[],
): MedicationCandidateProposer {
  return {
    id: "test-proposer",
    version: "test-proposer",
    liveLlm: false,
    propose: vi.fn().mockResolvedValue(items),
  };
}

function paraCandidate(): ProposedMedicationCandidate {
  return {
    candidateId: "l4:para-aci0243",
    kind: "WESTERN_DRUG",
    code: "PARACETAMOL",
    displayName: "对乙酰氨基酚",
    catalogItemId: CATALOG_ID,
    evidence: [],
  };
}

async function seedSyntheticApproved(
  catalog: InMemoryKnowledgeReferenceCatalogRepository,
) {
  await catalog.saveStagedRelease({
    release: {
      id: RELEASE_ID,
      tenantId: TENANT,
      clinicId: CLINIC,
      datasetId: "instruction-aci-0243",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      title: "ACI-0243 synthetic approved knowledge",
      publisher: "synthetic",
      versionLabel: "v1-synth",
      licenseKind: "SYNTHETIC_TEST_ONLY",
      sourceUrl: null,
      sourceRevision: null,
      contentSha256: "a".repeat(64),
      rowCount: 1,
      status: "ACTIVE",
      reviewStatus: "APPROVED",
      importedBy: "importer-aci0243",
      importedAt: "2026-09-19T00:00:00.000Z",
      reviewedBy: "reviewer-aci0243",
      reviewedAt: "2026-09-19T00:00:00.000Z",
      isPatientRecord: false,
    },
    audit: {
      id: "02430000-0243-4243-8243-0000000000c1",
      tenantId: TENANT,
      clinicId: CLINIC,
      eventType: "KNOWLEDGE_RELEASE_ACTIVATED",
      releaseId: RELEASE_ID,
      actorId: "reviewer-aci0243",
      actorRole: "DOCTOR",
      correlationId: "corr-aci-0243",
      datasetId: "instruction-aci-0243",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      failureCode: null,
      recordedAt: "2026-09-19T00:00:00.000Z",
    },
  });
  await saveReviewedInstructionTestFixture(catalog, {
    releaseId: RELEASE_ID,
    tenantId: TENANT,
    clinicId: CLINIC,
    instructions: [
      {
        id: INSTRUCTION_ID,
        releaseId: RELEASE_ID,
        tenantId: TENANT,
        clinicId: CLINIC,
        drugCode: "PARACETAMOL",
        genericName: "合成对乙酰氨基酚片",
        indications: [{ text: "发热、轻中度疼痛", icd10Code: "J06.9" }],
        contraindications: [{ text: "严重肝功能不全" }],
        adultDosage: {
          doseAmount: "500",
          doseUnit: "mg",
          route: "oral",
          frequency: "tid",
          minDurationDays: 3,
          maxDurationDays: 7,
        },
        sourceName: "synthetic-aci-0243",
        versionLabel: "v1-synth",
        reviewStatus: "APPROVED",
      },
    ],
  });
}

function billingSpy(): BillingProvider {
  return {
    searchServiceItems: vi.fn(),
    createCharge: vi.fn(),
    importOpeningReceivable: vi.fn(),
    getCharge: vi.fn(),
    getEncounterStatus: vi.fn(),
    postCharge: vi.fn(),
    recordPayment: vi.fn(),
    recordRefund: vi.fn(),
    voidCharge: vi.fn(),
    getDailySummary: vi.fn(),
  };
}

function stockSpy(): StockPostingRepository {
  return {
    listByEncounter: vi.fn(),
    findByIdempotencyKey: vi.fn(),
    save: vi.fn(),
    reserve: vi.fn(),
    update: vi.fn(),
  };
}

function dispenseSpy(): DispenseVerificationRepository {
  return {
    findByEncounter: vi.fn(),
    findByIdempotencyKey: vi.fn(),
    save: vi.fn(),
  };
}

async function appWith(overrides: Parameters<typeof buildApp>[0] = {}) {
  const audit =
    overrides.medicationCandidateAuditRepository ??
    new InMemoryMedicationCandidateAuditRepository();
  const receipts =
    overrides.medicationCandidateApplyReceiptRepository ??
    new InMemoryMedicationCandidateApplyReceiptRepository();
  const runs =
    overrides.medicationCandidateRunRepository ??
    new InMemoryMedicationCandidateRunRepository();
  const drafts = overrides.prescriptionDraftRepository;
  const writer =
    overrides.medicationCandidateApplyWriter ??
    (drafts
      ? new InMemoryMedicationCandidateApplyWriter({
          receipts,
          drafts,
          audit,
        })
      : undefined);
  const clinicalRecordAuditRepository: ClinicalRecordAuditRepository =
    overrides.clinicalRecordAuditRepository ?? {
      append: vi.fn().mockResolvedValue(undefined),
    };
  const encounterNoteRepository: EncounterNoteRepository = {
    findDraft: vi.fn().mockResolvedValue(undefined),
    findDraftSummaries: vi.fn().mockResolvedValue([]),
    saveDraft: vi.fn(),
    confirmNote: vi.fn(),
    correctNote: vi.fn(),
    listRevisions: vi.fn().mockResolvedValue([]),
  };
  const app = buildApp({
    principalResolver: principalFor("DOCTOR"),
    clinicalGateway: gateway(),
    clinicalRecordGateway: records(),
    safetyRulePackProvider: safetyProvider(),
    knowledgeReferenceCatalogRepository:
      new InMemoryKnowledgeReferenceCatalogRepository(),
    medicationCandidateProposer: proposerOf([paraCandidate()]),
    drugCatalogReader: drugCatalogReader(),
    encounterNoteRepository,
    prescriptionSafetyAuditRepository: {
      recordEvaluation: vi.fn().mockResolvedValue(undefined),
    },
    clinicalAuditOperationKey: "test-audit-key",
    clinicalRecordAuditRepository,
    now: () => new Date("2026-09-19T00:00:00.000Z"),
    ...overrides,
    medicationCandidateAuditRepository: audit,
    medicationCandidateRunRepository: runs,
    medicationCandidateApplyReceiptRepository: receipts,
    ...(writer ? { medicationCandidateApplyWriter: writer } : {}),
  });
  apps.push(app);
  return app;
}

async function signExplicitly(
  app: ReturnType<typeof buildApp>,
  evaluatedOverall: string,
) {
  return app.inject({
    method: "POST",
    url: `/v1/encounters/${ENCOUNTER_ID}/prescription-sign`,
    headers: { ...headers, "idempotency-key": "aci0243-sign" },
    payload:
      evaluatedOverall === "PASS"
        ? {}
        : {
            acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED",
            acknowledgmentText: "已知晓合成闭环中安全检查未完成或未覆盖全部族",
          },
  });
}

describe("ACI-0243 E1 synthetic clinical closed loop", () => {
  it("uses labeled synthetic approved knowledge, apply stays draft-only, then explicit sign creates MedicationRequest", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedSyntheticApproved(catalog);
    const drafts = new MemoryPrescriptionDraftRepository();
    const clinicalGateway = gateway();
    const billing = billingSpy();
    const stock = stockSpy();
    const dispense = dispenseSpy();
    const inventory: InventoryStatusReader = {
      findByDrugId: vi.fn(),
    };
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      prescriptionDraftRepository: drafts,
      clinicalGateway,
      billingProvider: billing,
      stockPostingRepository: stock,
      dispenseVerificationRepository: dispense,
      inventoryStatusReader: inventory,
    });

    const generated = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates`,
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const body = generated.json().data;
    expect(body.draftOnly).toBe(true);
    expect(body.formalState).toBe("blocked");
    const candidate = body.candidates.find(
      (row: { code: string }) => row.code === "PARACETAMOL",
    );
    expect(candidate?.selectable).toBe(true);
    expect(candidate?.instructionStatus).toBe("CONFIRMED");
    const evidenceReleaseId = candidate.evidence.find(
      (item: { releaseId?: string }) => item.releaseId,
    )?.releaseId;
    expect(evidenceReleaseId).toBe(RELEASE_ID);
    const release = await catalog.getRelease({
      tenantId: TENANT,
      clinicId: CLINIC,
      releaseId: RELEASE_ID,
    });
    expect(release?.sourceKind).toBe("SYNTHETIC_TEST_ONLY");
    expect(release?.licenseKind).toBe("SYNTHETIC_TEST_ONLY");
    expect(release?.sourceKind).not.toBe("FIRST_PARTY_LICENSED");
    expect(
      candidate.evidence.some((item: { originalSource?: string }) =>
        String(item.originalSource ?? "").includes("synthetic"),
      ),
    ).toBe(true);

    const applied = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates/${candidate.candidateId}/apply`,
      headers: { ...headers, "idempotency-key": "aci0243-apply" },
    });
    expect(applied.statusCode).toBe(200);
    expect(applied.json().data.signed).toBe(false);
    expect(applied.json().data.draftOnly).toBe(true);
    expect(applied.json().data.formalState).toBe("blocked");
    expect(drafts.saveDraftCalls).toBe(1);
    expect(drafts.signDraftCalls).toBe(0);
    expect(drafts.current?.status).toBe("DRAFT_AI_GENERATED");
    expect(drafts.current?.provenance.sourceType).toBe("AI_GENERATED");
    expect(clinicalGateway.syncFormalMedicationRequest).not.toHaveBeenCalled();
    expect(billing.createCharge).not.toHaveBeenCalled();
    expect(billing.postCharge).not.toHaveBeenCalled();
    expect(stock.save).not.toHaveBeenCalled();
    expect(dispense.save).not.toHaveBeenCalled();
    expect(inventory.findByDrugId).not.toHaveBeenCalled();

    const evaluated = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/prescription-draft/evaluate`,
      headers,
      payload: {},
    });
    expect(evaluated.statusCode).toBe(200);
    const overall = evaluated.json().data.evaluation.overallOutcome;
    expect(overall).not.toBeUndefined();
    expect(clinicalGateway.syncFormalMedicationRequest).not.toHaveBeenCalled();

    const signed = await signExplicitly(app, overall);
    expect(signed.statusCode, signed.json().error?.code).toBe(200);
    expect(drafts.signDraftCalls).toBe(1);
    expect(drafts.current?.status).toBe("SIGNED");
    expect(clinicalGateway.syncFormalMedicationRequest).toHaveBeenCalledTimes(
      1,
    );
    expect(billing.createCharge).not.toHaveBeenCalled();
    expect(stock.save).not.toHaveBeenCalled();
    expect(dispense.save).not.toHaveBeenCalled();
  });

  it("lets the doctor sign a manual draft when L4 knowledge is unavailable", async () => {
    const drafts = new MemoryPrescriptionDraftRepository();
    const clinicalGateway = gateway();
    const app = await appWith({
      knowledgeReferenceCatalogRepository: undefined,
      prescriptionDraftRepository: drafts,
      clinicalGateway,
    });
    const generated = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates`,
      headers,
    });
    expect(generated.statusCode).toBe(200);
    expect(generated.json().data.knowledgeDegraded).toBe(true);
    expect(generated.json().data.abstention.code).toBe("KNOWLEDGE_UNAVAILABLE");
    expect(
      generated
        .json()
        .data.candidates.every(
          (row: { safety?: { l4Overall?: string } }) =>
            row.safety?.l4Overall !== "PASS",
        ),
    ).toBe(true);
    expect(clinicalGateway.syncFormalMedicationRequest).not.toHaveBeenCalled();

    const saved = await app.inject({
      method: "PUT",
      url: `/v1/encounters/${ENCOUNTER_ID}/prescription-draft`,
      headers: { ...headers, "idempotency-key": "aci0243-manual-draft" },
      payload: { lines: [manualLine] },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().data.prescription.status).toBe("DRAFT");
    expect(drafts.current?.provenance.sourceType).toBe("manual");

    const evaluated = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/prescription-draft/evaluate`,
      headers,
      payload: {},
    });
    expect(evaluated.statusCode).toBe(200);
    const signed = await signExplicitly(
      app,
      evaluated.json().data.evaluation.overallOutcome,
    );
    expect(signed.statusCode).toBe(200);
    expect(clinicalGateway.syncFormalMedicationRequest).toHaveBeenCalledTimes(
      1,
    );
  });

  it("abstains when the safety engine is unconfigured and never defaults PASS", async () => {
    const app = await appWith({
      safetyRulePackProvider: undefined,
    });
    const response = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates`,
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.abstention.code).toBe(
      "SAFETY_ENGINE_UNAVAILABLE",
    );
    expect(response.json().data.candidates).toEqual([]);
    expect(JSON.stringify(response.json()).includes('"l4Overall":"PASS"')).toBe(
      false,
    );
  });

  it("abstains without confirmed diagnosis and does not write a draft", async () => {
    const drafts = new MemoryPrescriptionDraftRepository();
    const app = await appWith({
      clinicalRecordGateway: records({
        listConditions: vi.fn().mockResolvedValue([]),
      }),
      prescriptionDraftRepository: drafts,
    });
    const response = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates`,
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.abstention.code).toBe("NO_CONFIRMED_DIAGNOSIS");
    expect(response.json().data.candidates).toEqual([]);
    expect(drafts.saveDraftCalls).toBe(0);
  });

  it("denies generate and apply across tenant or clinic", async () => {
    const drafts = new MemoryPrescriptionDraftRepository();
    const app = await appWith({
      principalResolver: principalFor("DOCTOR", {
        tenantId: "tenant-b",
        clinicId: "clinic-a",
      }),
      prescriptionDraftRepository: drafts,
    });
    const generated = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates`,
      headers,
    });
    expect(generated.statusCode).toBe(403);
    expect(generated.json().error.code).toBe(
      "MEDICATION_CANDIDATE_ACCESS_FORBIDDEN",
    );

    const applied = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates/l4:para-aci0243/apply`,
      headers: { ...headers, "idempotency-key": "aci0243-cross-tenant" },
    });
    expect(applied.statusCode).toBe(403);
    expect(applied.json().error.code).toBe(
      "MEDICATION_CANDIDATE_ACCESS_FORBIDDEN",
    );
  });

  it("does not change candidate conclusions when inventory or price spies are present", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedSyntheticApproved(catalog);
    const drafts = new MemoryPrescriptionDraftRepository();
    const proposer = proposerOf([paraCandidate()]);
    const pricedItem = {
      ...catalogItem(),
      unitPrice: "999.99",
      availableQty: 0,
    } as DrugCatalogItem & { unitPrice: string; availableQty: number };
    const inventory: InventoryStatusReader = {
      findByDrugId: vi.fn().mockResolvedValue({
        drugId: CATALOG_ID,
        status: "OUT_OF_STOCK",
        source: { system: "ERP", label: "priced stock" },
      }),
    };
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      prescriptionDraftRepository: drafts,
      medicationCandidateProposer: proposer,
      drugCatalogReader: drugCatalogReader(pricedItem),
      inventoryStatusReader: inventory,
    });
    const generated = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates`,
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const candidate = generated.json().data.candidates[0];
    expect(candidate.code).toBe("PARACETAMOL");
    expect(candidate.selectable).toBe(true);
    expect(inventory.findByDrugId).not.toHaveBeenCalled();
    const proposedArgs = vi.mocked(proposer.propose).mock.calls[0]?.[0];
    expect(proposedArgs?.catalogItems?.[0]).toMatchObject({
      id: CATALOG_ID,
      clinicalCode: "PARACETAMOL",
    });
    const routeSource = readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        "../routes/medication-candidates.ts",
      ),
      "utf8",
    );
    expect(routeSource).not.toContain("inventoryStatusReader");
    expect(routeSource).not.toContain("billingProvider");
    expect(routeSource).not.toContain("stockPostingRepository");
    expect(routeSource).not.toContain("unitPrice");
    expect(routeSource).not.toContain("availableQty");
  });
});
