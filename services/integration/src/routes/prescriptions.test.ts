import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmptyClinicRulePack } from "../adapters/safety/safety-rule-packs.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import {
  prescriptionContentHash,
  prescriptionUiCopy,
  type PrescriptionDraft,
  type PrescriptionLineInput,
} from "../domain/prescription.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrescriptionSafetyAuditRepository } from "../ports/prescription-safety-audit-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { SafetyRulePackProvider } from "../ports/safety-rule-pack-provider.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "idempotency-key": "rx-draft-1",
};

const line: PrescriptionLineInput = {
  lineId: "line-1",
  drugCode: "AMOX",
  drugDisplayName: "阿莫西林",
  allergenCodes: [],
  doseAmount: "500",
  doseUnit: "mg",
  route: "oral",
  frequency: "tid",
  durationDays: "5",
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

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
    getDoctorWorkspace: vi.fn(),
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

async function appWith(overrides: Parameters<typeof buildApp>[0] = {}) {
  const created = buildApp({
    clinicalGateway: gateway(),
    prescriptionDraftRepository: repository(),
    principalResolver: doctor,
    clinicalRecordAuditRepository: auditRepo(),
    clinicalAuditOperationKey: "test-audit-key",
    safetyRulePackProvider: emptyPack,
    prescriptionSafetyAuditRepository: safetyAudit,
    ...overrides,
  });
  apps.push(created);
  return created;
}

describe("prescription draft and sign API", () => {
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
});
