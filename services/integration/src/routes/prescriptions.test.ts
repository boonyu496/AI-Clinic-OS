import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createEmptyClinicRulePack,
  withContentHash,
} from "../adapters/safety/safety-rule-packs.js";
import { createClinicP0CoreRulePack } from "../adapters/safety/clinic-p0-core-rule-pack.js";
import { buildApp } from "../app.js";
import { AppError } from "../errors.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import {
  prescriptionContentHash,
  prescriptionUiCopy,
  type PrescriptionDraft,
  type PrescriptionLineInput,
} from "../domain/prescription.js";
import { prescriptionPrintCopy } from "../domain/prescription-print.js";
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { EncounterNoteDraft } from "../domain/clinical-note.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrescriptionSafetyAuditRepository } from "../ports/prescription-safety-audit-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { SafetyRulePackProvider } from "../ports/safety-rule-pack-provider.js";
import { todayBoardRouteFixture } from "../testing/today-board-route-fixture.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "idempotency-key": "rx-draft-1",
};

const line: PrescriptionLineInput = {
  lineId: "line-1",
  catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
  drugCode: "AMOX",
  drugDisplayName: "阿莫西林",
  allergenCodes: [],
  doseAmount: "500",
  doseUnit: "mg",
  doseUnitLabel: "毫克",
  route: "oral",
  routeLabel: "口服",
  frequency: "tid",
  frequencyLabel: "每日三次",
  durationDays: "5",
  totalQuantity: "15",
  dispensingUnit: "capsule",
  dispensingUnitLabel: "胶囊",
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function allergyNote(text: string): EncounterNoteDraft {
  return {
    id: "note-1",
    encounterId: "encounter-7",
    patientId: "patient-7",
    status: "draft",
    reviewState: "not_submitted",
    formalState: "confirmed",
    version: 2,
    authorId: "doctor-1",
    provenance: {
      sourceType: "manual",
      authorId: "doctor-1",
      contentHash: "c".repeat(64),
      updatedAt: "2026-09-14T00:00:00.000Z",
    },
    subjective: text,
    updatedAt: "2026-09-14T00:00:00.000Z",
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
      id: "encounter-7",
      patientId: "patient-7",
      status: "in-progress",
      startedAt: "2026-08-13T00:00:00.000Z",
    }),
    getDoctorWorkspace: vi.fn().mockResolvedValue({
      patient: {
        id: "patient-7",
        displayName: "张三",
        birthDate: "1990-01-15",
        identityConfirmation: "recorded",
      },
      currentEncounter: {
        id: "encounter-7",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-13T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    }),
    syncFormalMedicationRequest: vi.fn().mockResolvedValue({
      medicationRequestIds: ["mr-1"],
    }),
  };
}

function draft(overrides: Partial<PrescriptionDraft> = {}): PrescriptionDraft {
  const contentHash = prescriptionContentHash([line]);
  return {
    id: "rx-1",
    encounterId: "encounter-7",
    patientId: "patient-7",
    status: "DRAFT",
    version: 1,
    authorId: "doctor-1",
    lines: [line],
    provenance: {
      sourceType: "manual",
      authorId: "doctor-1",
      contentHash,
      updatedAt: "2026-09-07T00:00:00.000Z",
    },
    uiCopy: prescriptionUiCopy,
    signGate: {
      allowed: false,
      code: "SAFETY_EVALUATION_MISSING_OR_STALE",
      message: "必须先对当前草稿版本完成安全检查。",
    },
    updatedAt: "2026-09-07T00:00:00.000Z",
    ...overrides,
  };
}

function repository(
  overrides: Partial<PrescriptionDraftRepository> = {},
): PrescriptionDraftRepository {
  const current = draft();
  return {
    findDraft: vi.fn().mockResolvedValue(current),
    saveDraft: vi.fn().mockResolvedValue(current),
    bindSafety: vi.fn().mockResolvedValue(current),
    reserveSign: vi.fn().mockResolvedValue(undefined),
    signDraft: vi.fn().mockResolvedValue(draft({ status: "SIGNED" })),
    declineDraft: vi.fn().mockResolvedValue(draft({ status: "DECLINED" })),
    ...overrides,
  };
}

function doctorPrincipal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "doctor-1",
    displayName: "张医生",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
    ...overrides,
  };
}

function nursePrincipal(): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "nurse-1",
    roleAssignments: [{ role: "NURSE", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [
      { type: "REGISTERED_NURSE", ...scope, active: true },
    ],
  };
}

const doctor: PrincipalResolver = {
  resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
};

function auditRepo(
  records: ClinicalRecordAuditInput[] = [],
): ClinicalRecordAuditRepository {
  return {
    append: vi.fn(async (input) => {
      records.push(input);
    }),
  };
}

const emptyPack: SafetyRulePackProvider = {
  getActivePack: vi.fn().mockResolvedValue(createEmptyClinicRulePack()),
};

const safetyAudit: PrescriptionSafetyAuditRepository = {
  recordEvaluation: vi.fn().mockResolvedValue(undefined),
};

function passedSafety() {
  return {
    overallOutcome: "PASS" as const,
    contentHash: prescriptionContentHash([line]),
    resultHash: "a".repeat(64),
    rulePackId: "pack",
    rulePackVersion: "1",
    rulePackContentHash: "b".repeat(64),
    evaluatedAt: "2026-09-07T00:00:00.000Z",
  };
}

function recordGateway(
  overrides: Partial<ClinicalRecordGateway> = {},
): ClinicalRecordGateway {
  return {
    assertPatientScope: vi.fn().mockResolvedValue(undefined),
    assertEncounterScope: vi.fn().mockResolvedValue({ patientId: "patient-7" }),
    assertCareRelationship: vi.fn().mockResolvedValue(undefined),
    listVitalSigns: vi.fn().mockResolvedValue([]),
    readVitalSign: vi.fn(),
    createVitalSign: vi.fn(),
    correctVitalSign: vi.fn(),
    listAllergies: vi.fn().mockResolvedValue([]),
    listConditions: vi.fn().mockResolvedValue([]),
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

function catalogItem(overrides: Record<string, unknown> = {}) {
  return {
    id: line.catalogItemId,
    name: "阿莫西林胶囊",
    specification: "0.25 g × 24 粒",
    baseStockUnit: "盒",
    status: "ACTIVE" as const,
    sourceSystem: "LOCAL_MVP" as const,
    createdAt: "2026-08-21T00:00:00.000Z",
    updatedAt: "2026-08-21T01:00:00.000Z",
    clinicalCode: "AMOX",
    doseProfile: {
      strengthAmount: "500",
      strengthUnit: "mg" as const,
      dispensingUnit: "capsule" as const,
    },
    ...overrides,
  };
}

function catalogReader(
  overrides: Partial<{
    search: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
  }> = {},
): DrugCatalogReader & {
  search: ReturnType<typeof vi.fn>;
  findById: ReturnType<typeof vi.fn>;
} {
  return {
    search: vi.fn().mockResolvedValue([catalogItem()]),
    findById: vi.fn().mockResolvedValue(catalogItem()),
    ...overrides,
  };
}

function noteRepository(note?: EncounterNoteDraft): EncounterNoteRepository {
  return {
    findDraft: vi.fn().mockResolvedValue(note),
    findDraftSummaries: vi.fn().mockResolvedValue([]),
    saveDraft: vi.fn(),
    confirmNote: vi.fn(),
    correctNote: vi.fn(),
    listRevisions: vi.fn().mockResolvedValue([]),
  };
}

async function appWith(overrides: Parameters<typeof buildApp>[0] = {}) {
  const created = buildApp({
    clinicalGateway: gateway(),
    clinicalRecordGateway: recordGateway(),
    prescriptionDraftRepository: repository(),
    principalResolver: doctor,
    clinicalRecordAuditRepository: auditRepo(),
    clinicalAuditOperationKey: "test-audit-key",
    safetyRulePackProvider: emptyPack,
    prescriptionSafetyAuditRepository: safetyAudit,
    drugCatalogReader: catalogReader(),
    encounterNoteRepository: noteRepository(),
    now: () => new Date("2026-09-14T00:00:00.000Z"),
    ...overrides,
  });
  apps.push(created);
  return created;
}

describe("prescription draft and sign API", () => {
  it("projects save, sign and same-key replay through the prescription API", async () => {
    const board = todayBoardRouteFixture(new Date("2026-09-14T00:00:00.000Z"));
    const signed = draft({
      status: "SIGNED",
      boundSafety: passedSafety(),
      medicationRequestIds: ["mr-1"],
    });
    const repo = repository({
      findDraft: vi
        .fn()
        .mockResolvedValue(draft({ boundSafety: passedSafety() })),
      signDraft: vi.fn().mockResolvedValue(signed),
    });
    const app = await appWith({
      ...board.options,
      prescriptionDraftRepository: repo,
    });
    const saved = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers,
      payload: { lines: [line] },
    });
    expect(saved.statusCode).toBe(200);
    expect((await board.counts(app, "2026-09-14")).rxUnsigned).toBe(1);

    const signRequest = {
      method: "POST" as const,
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers: { ...headers, "idempotency-key": "rx-board-sign-1" },
      payload: {},
    };
    const first = await app.inject(signRequest);
    expect(first.statusCode).toBe(200);
    expect((await board.counts(app, "2026-09-14")).rxUnsigned).toBe(0);
    expect((await board.counts(app, "2026-09-14")).dispensePending).toBe(1);
    const replay = await app.inject(signRequest);
    expect(replay.statusCode).toBe(200);
    expect((await board.counts(app, "2026-09-14")).dispensePending).toBe(1);
  });
  it("keeps the workflow closed unless identity and repository are configured", async () => {
    const app = buildApp({ clinicalGateway: gateway() });
    apps.push(app);
    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers,
      payload: { lines: [line] },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "PRESCRIPTION_WORKFLOW_UNCONFIGURED" },
    });
  });

  it("lets a nurse save a draft but never signs through PUT", async () => {
    const repo = repository();
    const app = await appWith({
      prescriptionDraftRepository: repo,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(nursePrincipal()),
      },
    });
    const saved = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers,
      payload: { lines: [line] },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().data.prescription.status).toBe("DRAFT");
    expect(repo.signDraft).not.toHaveBeenCalled();

    const signed = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {},
    });
    expect(signed.statusCode).toBe(403);
    expect(signed.json()).toMatchObject({
      error: {
        code: "PRESCRIPTION_SIGN_FORBIDDEN",
        message: prescriptionUiCopy.nurseCannotSign,
      },
    });
    expect(repo.signDraft).not.toHaveBeenCalled();
  });

  it("rejects saving a draft with zero lines at the route contract", async () => {
    const app = await appWith();
    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers,
      payload: { lines: [] },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("fails closed when the drug catalog is unconfigured", async () => {
    const app = await appWith({ drugCatalogReader: undefined });
    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers,
      payload: { lines: [line] },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "DRUG_CATALOG_UNCONFIGURED" },
    });
  });

  it("stamps clinic catalog names and Chinese usage labels on save", async () => {
    const repo = repository();
    const app = await appWith({ prescriptionDraftRepository: repo });
    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers,
      payload: { lines: [{ ...line, drugDisplayName: "客户端乱填" }] },
    });
    expect(response.statusCode).toBe(200);
    expect(repo.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          lines: [
            expect.objectContaining({
              drugDisplayName: "阿莫西林胶囊 0.25 g × 24 粒",
              drugCode: "AMOX",
              routeLabel: "口服",
              frequencyLabel: "每日三次",
              doseUnitLabel: "毫克",
              dispensingUnitLabel: "胶囊",
            }),
          ],
        }),
      }),
    );
  });

  it("persists a signed same-patient copy source on save", async () => {
    const repo = repository({
      findDraft: vi.fn(async (input) => {
        if (input.encounterId === "encounter-old") {
          return draft({
            id: "rx-old",
            encounterId: "encounter-old",
            status: "SIGNED",
            version: 3,
          });
        }
        return draft();
      }),
    });
    const app = await appWith({ prescriptionDraftRepository: repo });
    const copiedFrom = {
      encounterId: "encounter-old",
      prescriptionId: "rx-old",
      version: 3,
    };
    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers,
      payload: { lines: [line], copiedFrom },
    });
    expect(response.statusCode).toBe(200);
    expect(repo.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({ copiedFrom }),
      }),
    );
  });

  it("rejects an unsigned copy source", async () => {
    const app = await appWith({
      prescriptionDraftRepository: repository({
        findDraft: vi.fn().mockResolvedValue(
          draft({
            id: "rx-old",
            encounterId: "encounter-old",
            status: "DRAFT",
            version: 1,
          }),
        ),
      }),
    });
    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers,
      payload: {
        lines: [line],
        copiedFrom: {
          encounterId: "encounter-old",
          prescriptionId: "rx-old",
          version: 1,
        },
      },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("PRESCRIPTION_COPY_SOURCE_INVALID");
  });

  it("clears copy provenance when copiedFrom is null", async () => {
    const repo = repository();
    const app = await appWith({ prescriptionDraftRepository: repo });
    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers,
      payload: { lines: [line], copiedFrom: null },
    });
    expect(response.statusCode).toBe(200);
    expect(repo.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({ copiedFrom: null }),
      }),
    );
    expect(repo.findDraft).not.toHaveBeenCalled();
  });

  it("returns persisted copy provenance on GET", async () => {
    const copiedFrom = {
      encounterId: "encounter-old",
      prescriptionId: "rx-old",
      version: 3,
    };
    const current = draft();
    const app = await appWith({
      prescriptionDraftRepository: repository({
        findDraft: vi.fn().mockResolvedValue({
          ...current,
          provenance: { ...current.provenance, copiedFrom },
        }),
      }),
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers: {
        "x-tenant-id": "tenant-a",
        "x-clinic-id": "clinic-a",
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.prescription.provenance.copiedFrom).toEqual(
      copiedFrom,
    );
  });

  it("does not invent a clinical code for catalog items that have none", async () => {
    const app = await appWith({
      drugCatalogReader: catalogReader({
        findById: vi
          .fn()
          .mockResolvedValue(catalogItem({ clinicalCode: undefined })),
      }),
    });
    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers,
      payload: { lines: [line] },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe(
      "DRUG_CLINICAL_CODE_NOT_ESTABLISHED",
    );
  });

  it("rejects a doctor without physician qualification and an admin from signing", async () => {
    const unqualified = await appWith({
      principalResolver: {
        resolve: vi
          .fn()
          .mockResolvedValue(doctorPrincipal({ clinicalQualifications: [] })),
      },
    });
    const missingQual = await unqualified.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {},
    });
    expect(missingQual.statusCode).toBe(403);
    expect(missingQual.json().error.message).toBe(
      prescriptionUiCopy.qualificationRequired,
    );

    const admin = await appWith({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          doctorPrincipal({
            roleAssignments: [
              {
                role: "CLINIC_ADMIN",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                active: true,
              },
            ],
            clinicalQualifications: [],
          }),
        ),
      },
    });
    const adminSign = await admin.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {},
    });
    expect(adminSign.statusCode).toBe(403);
    expect(adminSign.json().error.message).toBe(
      prescriptionUiCopy.adminCannotSign,
    );
  });

  it("does not sign when safety is blocked, even with an acknowledgment", async () => {
    const repo = repository({
      findDraft: vi.fn().mockResolvedValue(
        draft({
          boundSafety: { ...passedSafety(), overallOutcome: "BLOCKED" },
        }),
      ),
    });
    const clinicalGateway = gateway();
    const app = await appWith({
      prescriptionDraftRepository: repo,
      clinicalGateway,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {
        acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED",
        acknowledgmentText: "仍要开",
      },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("SAFETY_BLOCKED_NO_OVERRIDE");
    expect(clinicalGateway.syncFormalMedicationRequest).not.toHaveBeenCalled();
    expect(repo.signDraft).not.toHaveBeenCalled();
  });

  it("rejects a stale expectedVersion before writing a formal MedicationRequest", async () => {
    const repo = repository({
      findDraft: vi.fn().mockResolvedValue(
        draft({
          version: 2,
          boundSafety: passedSafety(),
        }),
      ),
    });
    const clinicalGateway = gateway();
    const app = await appWith({
      prescriptionDraftRepository: repo,
      clinicalGateway,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: { expectedVersion: 1 },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("PRESCRIPTION_VERSION_CONFLICT");
    expect(clinicalGateway.syncFormalMedicationRequest).not.toHaveBeenCalled();
    expect(repo.signDraft).not.toHaveBeenCalled();
  });

  it("requires incomplete-check acknowledgment before signing an abstained evaluation", async () => {
    const repo = repository({
      findDraft: vi.fn().mockResolvedValue(
        draft({
          boundSafety: { ...passedSafety(), overallOutcome: "ABSTAINED" },
        }),
      ),
    });
    const app = await appWith({ prescriptionDraftRepository: repo });
    const denied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {},
    });
    expect(denied.statusCode).toBe(409);
    expect(denied.json().error.code).toBe("SAFETY_INCOMPLETE_ACK_REQUIRED");

    const signed = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {
        acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED",
        acknowledgmentText: "已知晓空规则包未完成检查",
      },
    });
    expect(signed.statusCode).toBe(200);
    expect(repo.signDraft).toHaveBeenCalledTimes(1);
  });

  it("fail-closes sign when audit write fails and does not return a signed result", async () => {
    const repo = repository({
      findDraft: vi
        .fn()
        .mockResolvedValue(draft({ boundSafety: passedSafety() })),
    });
    const app = await appWith({
      prescriptionDraftRepository: repo,
      clinicalRecordAuditRepository: {
        append: vi.fn().mockRejectedValue(new Error("audit down")),
      },
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("PRESCRIPTION_AUDIT_FAILED");
    expect(repo.signDraft).not.toHaveBeenCalled();
  });

  it("returns the existing signed prescription when the same key retries after success-audit failure", async () => {
    const signed = draft({
      status: "SIGNED",
      boundSafety: passedSafety(),
      medicationRequestIds: ["mr-1"],
    });
    const repo = repository({
      findDraft: vi
        .fn()
        .mockResolvedValueOnce(draft({ boundSafety: passedSafety() }))
        .mockResolvedValueOnce(draft({ boundSafety: passedSafety() }))
        .mockResolvedValueOnce(signed),
      signDraft: vi.fn().mockResolvedValue(signed),
    });
    const clinicalGateway = gateway();
    const append = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("success audit unavailable"))
      .mockResolvedValue(undefined);
    const app = await appWith({
      clinicalGateway,
      prescriptionDraftRepository: repo,
      clinicalRecordAuditRepository: { append },
    });
    const signHeaders = {
      ...headers,
      "idempotency-key": "rx-sign-audit-recovery",
    };

    const first = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers: signHeaders,
      payload: {},
    });
    const retry = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers: signHeaders,
      payload: {},
    });

    expect(first.statusCode).toBe(503);
    expect(first.json().error.code).toBe("PRESCRIPTION_AUDIT_FAILED");
    expect(retry.statusCode).toBe(200);
    expect(retry.json().data.prescription.status).toBe("SIGNED");
    expect(repo.signDraft).toHaveBeenCalledTimes(2);
    expect(clinicalGateway.syncFormalMedicationRequest).toHaveBeenCalledOnce();
  });

  it("keeps a repeated invalid sign replay at 409 when each failure audit is appended", async () => {
    const signed = draft({
      status: "SIGNED",
      boundSafety: passedSafety(),
      medicationRequestIds: ["mr-1"],
    });
    const repo = repository({
      findDraft: vi.fn().mockResolvedValue(signed),
      signDraft: vi
        .fn()
        .mockRejectedValue(
          new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "同一幂等键不能用于不同签方人或确认内容。",
            false,
          ),
        ),
    });
    const append = vi.fn().mockResolvedValue(undefined);
    const app = await appWith({
      prescriptionDraftRepository: repo,
      clinicalRecordAuditRepository: { append },
    });
    const signHeaders = {
      ...headers,
      "idempotency-key": "rx-sign-repeat-conflict",
    };
    const first = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers: signHeaders,
      payload: {},
    });
    const second = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers: signHeaders,
      payload: {},
    });

    expect(first.statusCode).toBe(409);
    expect(first.json().error.code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(
      append.mock.calls.filter((call) => call[0]?.outcome === "FAILED"),
    ).toHaveLength(2);
  });

  it("refuses to sign when formal MedicationRequest sync is unconfigured", async () => {
    const clinicalGateway = gateway();
    delete clinicalGateway.syncFormalMedicationRequest;
    const repo = repository({
      findDraft: vi
        .fn()
        .mockResolvedValue(draft({ boundSafety: passedSafety() })),
    });
    const app = await appWith({
      clinicalGateway,
      prescriptionDraftRepository: repo,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe(
      "PRESCRIPTION_FORMAL_SYNC_UNCONFIGURED",
    );
    expect(repo.signDraft).not.toHaveBeenCalled();
  });

  function printClinic(): ClinicProfileReadPort {
    return {
      read: vi.fn().mockResolvedValue({
        state: "configured",
        profile: {
          displayName: "示例诊所",
          timezone: "Asia/Shanghai",
        },
      }),
    };
  }

  function printGateway() {
    const created = gateway();
    created.getDoctorWorkspace = vi.fn().mockResolvedValue({
      patient: {
        id: "patient-7",
        displayName: "张三",
        gender: "male",
        birthDate: "1990-01-15",
        patientNumber: "MRN-7",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-7",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-13T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    });
    return created;
  }

  function signedRepo() {
    return repository({
      findDraft: vi.fn().mockResolvedValue(
        draft({
          status: "SIGNED",
          signedAt: "2026-09-07T04:00:00.000Z",
          signedBy: "doctor-1",
          medicationRequestIds: ["mr-1"],
          boundSafety: passedSafety(),
        }),
      ),
    });
  }

  it("prints only a signed prescription and records print audit", async () => {
    const records: ClinicalRecordAuditInput[] = [];
    const app = await appWith({
      clinicalGateway: printGateway(),
      prescriptionDraftRepository: signedRepo(),
      clinicProfileReadPort: printClinic(),
      clinicalRecordAuditRepository: auditRepo(records),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-print",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.document.documentTitle).toBe("门诊正式处方");
    expect(response.json().data.html).toContain("阿莫西林");
    expect(records.map((item) => item.action)).toEqual([
      "PRESCRIPTION_PRINT",
      "PRESCRIPTION_PRINT",
    ]);
    expect(records.map((item) => item.outcome)).toEqual([
      "ATTEMPTED",
      "SUCCEEDED",
    ]);
  });

  it("honors large font and preview without removing quantity or creating clinical records", async () => {
    const records: ClinicalRecordAuditInput[] = [];
    const gateway = printGateway();
    const app = await appWith({
      clinicalGateway: gateway,
      prescriptionDraftRepository: signedRepo(),
      clinicProfileReadPort: printClinic(),
      clinicalRecordAuditRepository: auditRepo(records),
    });
    const large = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-print",
      headers,
      payload: { mode: "large_font" },
    });
    expect(large.statusCode).toBe(200);
    expect(large.json().data.mode).toBe("large_font");
    expect(large.json().data.html).toContain("font-size: 18px");
    expect(large.json().data.html).toContain("总量");
    expect(records[0]?.protectedSnapshotHash).toMatch(/^[a-f0-9]{64}$/);
    expect(records[0]?.protectedSnapshotHash).toBe(
      records[1]?.protectedSnapshotHash,
    );
    const preview = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/prescription-print?mode=large_font",
      headers,
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().data.html).toBe(large.json().data.html);
    expect(records.at(-1)?.action).toBe("PRESCRIPTION_PRINT_PREVIEW");
    expect(gateway.syncFormalMedicationRequest).not.toHaveBeenCalled();
    const invalid = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-print",
      headers,
      payload: { mode: "unknown" },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it("refuses to print an unsigned or AI draft as a formal prescription", async () => {
    const unsigned = await appWith({
      clinicalGateway: printGateway(),
      prescriptionDraftRepository: repository(),
      clinicProfileReadPort: printClinic(),
    });
    const unsignedResponse = await unsigned.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/prescription-print",
      headers,
    });
    expect(unsignedResponse.statusCode).toBe(409);
    expect(unsignedResponse.json().error.code).toBe("NOT_SIGNED");

    const ai = await appWith({
      clinicalGateway: printGateway(),
      prescriptionDraftRepository: repository({
        findDraft: vi
          .fn()
          .mockResolvedValue(draft({ status: "DRAFT_AI_GENERATED" })),
      }),
      clinicProfileReadPort: printClinic(),
    });
    const aiResponse = await ai.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/prescription-print",
      headers,
    });
    expect(aiResponse.statusCode).toBe(409);
    expect(aiResponse.json().error.message).toBe(
      prescriptionPrintCopy.aiDraftCannotPrint,
    );
  });

  it("lets a nurse print a signed prescription but rejects clinic admin", async () => {
    const nurseApp = await appWith({
      clinicalGateway: printGateway(),
      prescriptionDraftRepository: signedRepo(),
      clinicProfileReadPort: printClinic(),
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(nursePrincipal()),
      },
    });
    const nursePrint = await nurseApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-print",
      headers,
      payload: {},
    });
    expect(nursePrint.statusCode).toBe(200);

    const adminApp = await appWith({
      clinicalGateway: printGateway(),
      prescriptionDraftRepository: signedRepo(),
      clinicProfileReadPort: printClinic(),
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          doctorPrincipal({
            roleAssignments: [
              {
                role: "CLINIC_ADMIN",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                active: true,
              },
            ],
            clinicalQualifications: [],
          }),
        ),
      },
    });
    const adminPrint = await adminApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-print",
      headers,
      payload: {},
    });
    expect(adminPrint.statusCode).toBe(403);
    expect(adminPrint.json().error.message).toBe(
      prescriptionPrintCopy.adminCannotPrint,
    );
  });

  it("does not return a print document when print audit fails", async () => {
    const app = await appWith({
      clinicalGateway: printGateway(),
      prescriptionDraftRepository: signedRepo(),
      clinicProfileReadPort: printClinic(),
      clinicalRecordAuditRepository: {
        append: vi.fn().mockRejectedValue(new Error("audit down")),
      },
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/prescription-print",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("PRESCRIPTION_AUDIT_FAILED");
    expect(response.json().data).toBeUndefined();
  });
});

describe("prescription draft evaluate snapshot", () => {
  it("rejects client-supplied patientContext", async () => {
    const app = await appWith();
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-draft/evaluate",
      headers,
      payload: {
        patientContext: {
          allergyEstablishment: "NO_KNOWN_ALLERGY",
          allergies: [],
          pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
          hepaticFunction: "NORMAL",
          renalFunction: "NORMAL",
          conditionEstablishment: "ESTABLISHED",
          conditionCodes: [],
          currentMedicationCodes: [],
          redFlagEstablishment: "ESTABLISHED",
          redFlagCodes: [],
        },
      },
    });
    expect(response.statusCode).toBe(400);
  });

  it("builds age from birthDate and never treats empty allergy history as NKA", async () => {
    const bindSafety = vi.fn(async (input) =>
      draft({
        boundSafety: input.boundSafety,
        signGate: {
          allowed: false,
          code: "SAFETY_INCOMPLETE_ACK_REQUIRED",
          message: prescriptionUiCopy.abstainAckRequired,
        },
      }),
    );
    const app = await appWith({
      prescriptionDraftRepository: repository({ bindSafety }),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-draft/evaluate",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.snapshot.ageYears).toBe(36);
    expect(body.data.snapshot.patientContext.allergyEstablishment).toBe(
      "NOT_ESTABLISHED",
    );
    expect(body.data.evaluation.overallOutcome).toBe("ABSTAINED");
    expect(body.data.snapshot.incompleteFamilies).toContain("ALLERGY");
    expect(
      body.data.snapshot.families.find(
        (item: { id: string }) => item.id === "CURRENT_MEDICATION",
      )?.status,
    ).toBe("CONFIRMED");
    expect(bindSafety.mock.calls[0]?.[0].boundSafety.snapshotHash).toBe(
      body.data.snapshot.inputHash,
    );
  });

  it("keeps confirmed NKA distinct from an empty allergy list", async () => {
    const app = await appWith({
      clinicalRecordGateway: recordGateway({
        listAllergies: vi.fn().mockResolvedValue([
          {
            id: "nka-1",
            version: "1",
            clinicalStatus: "active",
            verificationStatus: "confirmed",
            code: [{ system: "http://snomed.info/sct", code: "716186003" }],
            recordedDate: "2026-09-05T09:00:00.000Z",
            recorderReference: "PractitionerRole/role-1",
            noKnownAllergy: true,
          },
        ]),
      }),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-draft/evaluate",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    expect(
      response.json().data.snapshot.patientContext.allergyEstablishment,
    ).toBe("NO_KNOWN_ALLERGY");
    expect(
      response
        .json()
        .data.snapshot.families.find(
          (item: { id: string }) => item.id === "ALLERGY",
        ).status,
    ).toBe("CONFIRMED");
  });

  it("fails closed when clinical facts cannot be loaded", async () => {
    const app = await appWith({
      clinicalRecordGateway: undefined,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-draft/evaluate",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("CLINICAL_HISTORY_UNCONFIGURED");
  });

  it("rejects signing when the bound snapshot no longer matches live facts", async () => {
    const app = await appWith({
      prescriptionDraftRepository: repository({
        findDraft: vi.fn().mockResolvedValue(
          draft({
            boundSafety: {
              ...passedSafety(),
              snapshotHash: "c".repeat(64),
            },
            signGate: {
              allowed: true,
              code: "READY_TO_SIGN",
              message: prescriptionUiCopy.signConfirmPrompt,
            },
          }),
        ),
      }),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe(
      "SAFETY_EVALUATION_MISSING_OR_STALE",
    );
  });

  it("blocks evaluation when active current medication causes duplicate therapy", async () => {
    const app = await appWith({
      safetyRulePackProvider: {
        getActivePack: vi.fn().mockResolvedValue(
          withContentHash({
            ...createEmptyClinicRulePack(),
            coverage: {
              ...createEmptyClinicRulePack().coverage,
              DUPLICATE_THERAPY: "COVERED",
            },
          }),
        ),
      },
      clinicalRecordGateway: recordGateway({
        listMedicationRequests: vi.fn().mockResolvedValue([
          {
            id: "mr-active-1",
            patientId: "patient-7",
            status: "active",
            intent: "order",
            drugCode: "AMOX",
            drugDisplayName: "阿莫西林胶囊",
            authoredOn: "2026-09-01T00:00:00.000Z",
          },
        ]),
      }),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-draft/evaluate",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.evaluation.overallOutcome).toBe("BLOCKED");
    expect(body.data.evaluation.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DUPLICATE_THERAPY",
          outcome: "BLOCK",
          code: "DUPLICATE_THERAPY_DRUG",
          drugCodes: ["AMOX"],
        }),
      ]),
    );
    expect(body.data.snapshot.patientContext.currentMedicationCodes).toEqual([
      "AMOX",
    ]);
    expect(
      body.data.snapshot.families.find(
        (item: { id: string }) => item.id === "CURRENT_MEDICATION",
      )?.status,
    ).toBe("CONFIRMED");
    expect(body.data.snapshot.sourceRefs).toEqual(
      expect.arrayContaining([
        {
          resourceType: "MedicationRequest",
          id: "mr-active-1",
        },
      ]),
    );
  });

  it("blocks evaluation and rejects sign when active current medication causes drug interaction under clinic.p0.core", async () => {
    const ibuLine: PrescriptionLineInput = {
      ...line,
      drugCode: "IBUPROFEN",
      drugDisplayName: "布洛芬片",
    };
    let currentDraft = draft({ lines: [ibuLine] });
    const repo = repository({
      findDraft: vi.fn(async () => currentDraft),
      bindSafety: vi.fn(async (input) => {
        currentDraft = {
          ...currentDraft,
          boundSafety: input.boundSafety,
          signGate: {
            allowed: false,
            code: "SAFETY_BLOCKED_NO_OVERRIDE",
            message: "处方存在被安全规则阻断的项目，不能签署。",
          },
        };
        return currentDraft;
      }),
    });
    const clinicalGateway = gateway();
    const app = await appWith({
      prescriptionDraftRepository: repo,
      clinicalGateway,
      safetyRulePackProvider: {
        getActivePack: vi.fn().mockResolvedValue(createClinicP0CoreRulePack()),
      },
      clinicalRecordGateway: recordGateway({
        listMedicationRequests: vi.fn().mockResolvedValue([
          {
            id: "mr-warfarin",
            patientId: "patient-7",
            status: "active",
            intent: "order",
            drugCode: "WARFARIN",
            drugDisplayName: "华法林钠片",
            authoredOn: "2026-09-01T00:00:00.000Z",
          },
        ]),
      }),
    });

    const evalResponse = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-draft/evaluate",
      headers,
      payload: {},
    });
    expect(evalResponse.statusCode).toBe(200);
    const body = evalResponse.json();
    expect(body.data.evaluation.overallOutcome).toBe("BLOCKED");
    expect(body.data.evaluation.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "INTERACTION",
          outcome: "BLOCK",
          code: "INTERACTION_MATCH",
          drugCodes: expect.arrayContaining(["WARFARIN", "IBUPROFEN"]),
        }),
      ]),
    );

    const signResponse = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {
        acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED",
        acknowledgmentText: "已知晓",
      },
    });
    expect(signResponse.statusCode).toBe(409);
    expect(signResponse.json().error.code).toBe("SAFETY_BLOCKED_NO_OVERRIDE");
    expect(clinicalGateway.syncFormalMedicationRequest).not.toHaveBeenCalled();
    expect(repo.signDraft).not.toHaveBeenCalled();
  });
});

describe("ACI-0303 prescription fail-closed repairs", () => {
  it("rejects a calculable quantity mismatch before saving a draft", async () => {
    const repo = repository();
    const app = await appWith({ prescriptionDraftRepository: repo });
    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/prescription-draft",
      headers,
      payload: { lines: [{ ...line, totalQuantity: "1" }] },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("PRESCRIPTION_QUANTITY_MISMATCH");
    expect(repo.saveDraft).not.toHaveBeenCalled();
  });

  it("blocks signing when a missing identity display name would otherwise be optional", async () => {
    const principalWithoutName = {
      ...doctorPrincipal(),
      displayName: undefined,
    };
    const clinicalGateway = gateway();
    const app = await appWith({
      clinicalGateway,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(principalWithoutName),
      },
      prescriptionDraftRepository: repository({
        findDraft: vi
          .fn()
          .mockResolvedValue(draft({ boundSafety: passedSafety() })),
      }),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {},
    });
    expect(response.json().error.code).toBe("PRACTITIONER_NAME_REQUIRED");
    expect(clinicalGateway.syncFormalMedicationRequest).not.toHaveBeenCalled();
  });

  it("rejects a 1000 mg dose with only one 500 mg capsule per administration", async () => {
    const clinicalGateway = gateway();
    const insufficient = {
      ...line,
      doseAmount: "1000",
      durationDays: "3",
      totalQuantity: "9",
    };
    const app = await appWith({
      clinicalGateway,
      prescriptionDraftRepository: repository({
        findDraft: vi.fn().mockResolvedValue(
          draft({
            lines: [insufficient],
            provenance: {
              ...draft().provenance,
              contentHash: prescriptionContentHash([insufficient]),
            },
            boundSafety: {
              ...passedSafety(),
              contentHash: prescriptionContentHash([insufficient]),
            },
          }),
        ),
      }),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {},
    });
    expect(response.json().error.code).toBe("PRESCRIPTION_QUANTITY_MISMATCH");
    expect(clinicalGateway.syncFormalMedicationRequest).not.toHaveBeenCalled();
  });

  it.each([
    ["否认药物过敏史。", "CONFIRMED"],
    ["否认过敏史，但有青霉素过敏。", "CONFLICT"],
    ["不能否认过敏史。", "CONFLICT"],
  ])(
    "evaluates the scoped note with confirmed NKA: %s",
    async (text, status) => {
      const clinicalGateway = gateway();
      const app = await appWith({
        clinicalGateway,
        encounterNoteRepository: noteRepository(allergyNote(text)),
        clinicalRecordGateway: recordGateway({
          listAllergies: vi.fn().mockResolvedValue([
            {
              id: "nka-1",
              version: "1",
              clinicalStatus: "active",
              verificationStatus: "confirmed",
              code: [{ system: "http://snomed.info/sct", code: "716186003" }],
              recordedDate: "2026-09-05T09:00:00.000Z",
              recorderReference: "PractitionerRole/role-1",
              noKnownAllergy: true,
            },
          ]),
        }),
      });
      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-7/prescription-draft/evaluate",
        headers,
        payload: {},
      });
      expect(response.statusCode).toBe(200);
      expect(
        response
          .json()
          .data.snapshot.families.find(
            (item: { id: string }) => item.id === "ALLERGY",
          ).status,
      ).toBe(status);
      expect(
        clinicalGateway.syncFormalMedicationRequest,
      ).not.toHaveBeenCalled();
    },
  );

  it("reads the scoped note and upgrades an allergy mention to a conflict", async () => {
    const app = await appWith({
      encounterNoteRepository: noteRepository(
        allergyNote("患者述青霉素过敏，曾出现皮疹。"),
      ),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-draft/evaluate",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    expect(
      response
        .json()
        .data.snapshot.families.find(
          (item: { id: string }) => item.id === "ALLERGY",
        ).status,
    ).toBe("CONFLICT");
  });

  it("requires a new safety evaluation after note text changes before signing", async () => {
    let current = draft();
    const repo = repository({
      findDraft: vi.fn(async () => current),
      bindSafety: vi.fn(async (input) => {
        current = draft({ boundSafety: input.boundSafety });
        return current;
      }),
    });
    const notes = noteRepository();
    vi.mocked(notes.findDraft)
      .mockResolvedValueOnce(allergyNote("患者记录待补充。"))
      .mockResolvedValue(allergyNote("患者记录已补充。"));
    const clinicalGateway = gateway();
    const app = await appWith({
      prescriptionDraftRepository: repo,
      encounterNoteRepository: notes,
      clinicalGateway,
    });
    const evaluated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-draft/evaluate",
      headers,
      payload: {},
    });
    expect(evaluated.statusCode).toBe(200);

    const signed = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers,
      payload: {
        acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED",
        acknowledgmentText: "已检查当前病历与安全事实",
      },
    });
    expect(signed.statusCode).toBe(409);
    expect(signed.json().error.code).toBe("SAFETY_EVALUATION_MISSING_OR_STALE");
    expect(clinicalGateway.syncFormalMedicationRequest).not.toHaveBeenCalled();
    expect(repo.signDraft).not.toHaveBeenCalled();
  });
});
