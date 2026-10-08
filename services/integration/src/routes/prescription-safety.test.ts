import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalSafetyRulePackProvider } from "../adapters/safety/local-safety-rule-pack-provider.js";
import { InMemoryPrescriptionSafetyAuditRepository } from "../adapters/safety/in-memory-prescription-safety-audit-repository.js";
import { createSyntheticTestRulePack } from "../adapters/safety/safety-rule-packs.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "safety-eval-1",
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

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

const doctor: PrincipalResolver = {
  resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
};

function payload(overrides: Record<string, unknown> = {}) {
  return {
    patientId: "11111111-1111-4111-8111-111111111111",
    encounterId: "22222222-2222-4222-8222-222222222222",
    patientContext: {
      allergyEstablishment: "NO_KNOWN_ALLERGY",
      allergies: [],
      ageYears: 30,
      pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
      hepaticFunction: "NORMAL",
      renalFunction: "NORMAL",
      conditionEstablishment: "ESTABLISHED",
      conditionCodes: [],
      currentMedicationCodes: [],
      redFlagEstablishment: "ESTABLISHED",
      redFlagCodes: [],
    },
    lines: [
      {
        lineId: "line-1",
        drugCode: "SYN.AMOX",
        allergenCodes: ["SYN.PENICILLIN"],
        doseAmount: "500",
        doseUnit: "mg",
        route: "oral",
        frequency: "tid",
        durationDays: "7",
      },
    ],
    ...overrides,
  };
}

describe("prescription safety evaluate API", () => {
  it("rejects bypass fields at the HTTP boundary before evaluation or audit", async () => {
    const provider = { getActivePack: vi.fn() };
    const audit = new InMemoryPrescriptionSafetyAuditRepository();
    const recordEvaluation = vi.spyOn(audit, "recordEvaluation");
    const app = buildApp({
      principalResolver: doctor,
      safetyRulePackProvider: provider,
      prescriptionSafetyAuditRepository: audit,
    });
    apps.push(app);

    for (const requestPayload of [
      payload({ bypassSafety: true }),
      payload({
        patientContext: {
          ...payload().patientContext,
          emergency_override: false,
        },
      }),
      payload({
        patientContext: {
          ...payload().patientContext,
          allergyEstablishment: "HAS_ALLERGIES",
          allergies: [
            {
              substanceCode: "SYN.PENICILLIN",
              clinicalStatus: "active",
              bypassSafety: false,
            },
          ],
        },
      }),
      payload({
        patientContext: {
          ...payload().patientContext,
          allergyEstablishment: "HAS_ALLERGIES",
          allergies: [
            {
              substanceCode: "SYN.PENICILLIN",
              clinicalStatus: "active",
              skip_safety: 0,
            },
          ],
        },
      }),
    ]) {
      const response = await app.inject({
        method: "POST",
        url: "/v1/prescription-safety/evaluate",
        headers,
        payload: requestPayload,
      });
      expect(response.statusCode).toBe(400);
      expect(provider.getActivePack).not.toHaveBeenCalled();
      expect(recordEvaluation).not.toHaveBeenCalled();
    }
    expect(audit.records).toHaveLength(0);
  });

  it("evaluates a synthetic pack and records a minimized audit event", async () => {
    const audit = new InMemoryPrescriptionSafetyAuditRepository();
    const app = buildApp({
      principalResolver: doctor,
      safetyRulePackProvider: new LocalSafetyRulePackProvider(
        createSyntheticTestRulePack(),
      ),
      prescriptionSafetyAuditRepository: audit,
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/prescription-safety/evaluate",
      headers,
      payload: payload(),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        evaluation: {
          overallOutcome: "PASS",
          engineVersion: "safety-engine-v1",
          rulePackLicense: "SYNTHETIC_TEST_ONLY",
        },
        draftOnly: true,
        formalState: "blocked",
      },
      correlationId: "safety-eval-1",
    });
    expect(audit.records).toHaveLength(1);
    expect(audit.records[0]).toMatchObject({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      overallOutcome: "PASS",
      correlationId: "safety-eval-1",
    });
    expect(JSON.stringify(audit.records[0])).not.toContain("SYN.PENICILLIN");
    expect(JSON.stringify(audit.records[0])).not.toContain("doseAmount");
  });

  it("returns ABSTAINED for the empty clinic pack and never claims a pass", async () => {
    const app = buildApp({
      principalResolver: doctor,
      safetyRulePackProvider: new LocalSafetyRulePackProvider(),
      prescriptionSafetyAuditRepository:
        new InMemoryPrescriptionSafetyAuditRepository(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/prescription-safety/evaluate",
      headers,
      payload: payload(),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.evaluation.overallOutcome).toBe("ABSTAINED");
    expect(response.json().data.formalState).toBe("blocked");
  });

  it("denies a nurse before loading the rule pack", async () => {
    const provider = {
      getActivePack: vi.fn(),
    };
    const app = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          doctorPrincipal({
            roleAssignments: [
              {
                role: "NURSE",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                active: true,
              },
            ],
            clinicalQualifications: [
              {
                type: "REGISTERED_NURSE",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                active: true,
              },
            ],
          }),
        ),
      },
      safetyRulePackProvider: provider,
      prescriptionSafetyAuditRepository:
        new InMemoryPrescriptionSafetyAuditRepository(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/prescription-safety/evaluate",
      headers,
      payload: payload(),
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: {
        code: "PRESCRIPTION_SAFETY_ACCESS_FORBIDDEN",
        correlationId: "safety-eval-1",
      },
    });
    expect(provider.getActivePack).not.toHaveBeenCalled();
  });

  it("fails closed when audit write fails and does not return the evaluation", async () => {
    const app = buildApp({
      principalResolver: doctor,
      safetyRulePackProvider: new LocalSafetyRulePackProvider(
        createSyntheticTestRulePack(),
      ),
      prescriptionSafetyAuditRepository: {
        recordEvaluation: vi.fn().mockRejectedValue(new Error("audit down")),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/prescription-safety/evaluate",
      headers,
      payload: payload(),
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: "PRESCRIPTION_SAFETY_AUDIT_FAILED",
        correlationId: "safety-eval-1",
        retryable: true,
      },
    });
    expect(response.json().data).toBeUndefined();
  });

  it("fails closed when the audit repository is unconfigured", async () => {
    const app = buildApp({
      principalResolver: doctor,
      safetyRulePackProvider: new LocalSafetyRulePackProvider(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/prescription-safety/evaluate",
      headers,
      payload: payload(),
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "PRESCRIPTION_SAFETY_AUDIT_UNCONFIGURED" },
    });
  });
});
