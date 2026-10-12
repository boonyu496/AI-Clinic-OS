import { expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import {
  formalFixture,
  scope,
  principal,
} from "../application/diagnosis-catalog-formal.test-fixtures.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";

const headers = {
  "x-tenant-id": scope.tenantId,
  "x-clinic-id": scope.clinicId,
};
function fixture() {
  const f = formalFixture();
  const createCondition = vi.fn().mockImplementation(async (input) => ({
    id: "fixture-condition",
    version: "1",
    ...input.condition,
    code: input.condition.code.map(
      (c: { system: string; code: string; display?: string }) => ({
        ...c,
        version: f.release.datasetVersion,
      }),
    ),
  }));
  const begin = vi.fn().mockResolvedValue({
    id: "fixture-intent",
    idempotencyReference: "a".repeat(64),
    isReplay: false,
    status: "PENDING",
  });
  const app = buildApp({
    principalResolver: { resolve: async () => principal },
    diagnosisCatalogReleaseRepository: f.repository,
    diagnosisSourceUseReceiptProvider: f.uses,
    diagnosisPhysicianCatalogCosignProvider: f.cosigns,
    clinicMedicalProfileRepository: f.profiles,
    clinicalRecordGateway: {
      assertEncounterScope: async () => ({ patientId: "fixture-patient" }),
      createCondition,
    } as unknown as ClinicalRecordGateway,
    clinicalAccessAuditRepository: { recordRead: async () => {} },
    clinicalWriteIntentRepository: {
      begin,
      recordSuccess: async () => {},
      recordFailure: async () => {},
      markOutcomeUnknown: async () => {},
      listOutstanding: async () => [],
    },
  });
  return { ...f, app, begin, createCondition };
}
it.each(["search", "confirm"])(
  "rejects another role's cosign at the %s HTTP boundary",
  async (operation) => {
    const f = fixture();
    try {
      f.cosigns.read.mockResolvedValue({
        ...f.cosign,
        practitionerRoleReference: "PractitionerRole/SYNTHETIC-other",
      });
      const response = await f.app.inject(
        operation === "search"
          ? {
              method: "GET",
              url: `/v1/diagnosis-catalog/releases/${f.release.id}/formal-codes?q=K04`,
              headers,
            }
          : {
              method: "POST",
              url: "/v1/encounters/fixture-encounter/conditions",
              headers: {
                ...headers,
                "idempotency-key": "fixture-condition-key",
              },
              payload: {
                encounterId: "fixture-encounter",
                code: f.code,
                catalogSelection: f.selection,
              },
            },
      );
      expect(response.statusCode).toBe(409);
      expect(response.json().error.code).toBe(
        "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED",
      );
      expect(f.begin).not.toHaveBeenCalled();
      expect(f.createCondition).not.toHaveBeenCalled();
    } finally {
      await f.app.close();
    }
  },
);
it("searches and confirms exactly the same official row through real buildApp HTTP", async () => {
  const f = fixture();
  try {
    const search = await f.app.inject({
      method: "GET",
      url: `/v1/diagnosis-catalog/releases/${f.release.id}/formal-codes?q=${f.row.mainCode}`,
      headers,
    });
    expect(search.statusCode).toBe(200);
    const entry = search
      .json()
      .entries.find((e: { code: string }) => e.code === f.row.mainCode);
    expect(entry.catalogSelection).toEqual(f.selection);
    const { catalogSelection, ...coding } = entry;
    const confirm = await f.app.inject({
      method: "POST",
      url: "/v1/encounters/fixture-encounter/conditions",
      headers: { ...headers, "idempotency-key": "fixture-condition-key" },
      payload: {
        encounterId: "fixture-encounter",
        code: [coding],
        catalogSelection,
      },
    });
    expect(confirm.statusCode).toBe(200);
    expect(confirm.json().data.item.catalogSelection).toEqual(f.selection);
    expect(f.createCondition).toHaveBeenCalledOnce();
  } finally {
    await f.app.close();
  }
});
it.each(["crossClinic", "missingCosign", "expiredCosign", "unknownQuery"])(
  "blocks %s at formal search",
  async (mode) => {
    const f = fixture();
    try {
      if (mode === "missingCosign") f.cosigns.read.mockResolvedValue(undefined);
      if (mode === "expiredCosign")
        f.cosigns.read.mockResolvedValue({
          ...f.cosign,
          validUntil: "2000-01-01T00:00:00.000Z",
        });
      const r = await f.app.inject({
        method: "GET",
        url: `/v1/diagnosis-catalog/releases/${f.release.id}/formal-codes?q=K04${mode === "unknownQuery" ? "&approved=true" : ""}`,
        headers: {
          ...headers,
          ...(mode === "crossClinic" ? { "x-clinic-id": "other" } : {}),
        },
      });
      expect(r.statusCode).toBe(
        mode === "crossClinic" ? 403 : mode === "unknownQuery" ? 400 : 409,
      );
      expect(f.begin).not.toHaveBeenCalled();
      expect(f.createCondition).not.toHaveBeenCalled();
    } finally {
      await f.app.close();
    }
  },
);
it("rejects caller rights and mixed coding even after a successful search", async () => {
  const f = fixture();
  try {
    for (const extra of [
      { sourceUseReceipt: {} },
      { catalogSelection: { ...f.selection, current: true } },
      {
        code: [
          ...f.code,
          { system: "http://hl7.org/fhir/sid/icd-10", code: "I10" },
        ],
      },
    ]) {
      const r = await f.app.inject({
        method: "POST",
        url: "/v1/encounters/fixture-encounter/conditions",
        headers: { ...headers, "idempotency-key": "fixture-condition-key" },
        payload: {
          encounterId: "fixture-encounter",
          code: f.code,
          catalogSelection: f.selection,
          ...extra,
        },
      });
      expect([400, 409]).toContain(r.statusCode);
    }
    expect(f.begin).not.toHaveBeenCalled();
    expect(f.createCondition).not.toHaveBeenCalled();
  } finally {
    await f.app.close();
  }
});
it("keeps formal search unavailable and health live without any actual configuration", async () => {
  const app = buildApp({
    principalResolver: { resolve: async () => principal },
  });
  try {
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/v1/diagnosis-catalog/releases/c0f0852e-23a5-4ae8-b27e-97628f6747d2/formal-codes?q=K04",
          headers,
        })
      ).statusCode,
    ).toBe(503);
    expect(
      (await app.inject({ method: "GET", url: "/health/live" })).statusCode,
    ).toBe(200);
  } finally {
    await app.close();
  }
});
