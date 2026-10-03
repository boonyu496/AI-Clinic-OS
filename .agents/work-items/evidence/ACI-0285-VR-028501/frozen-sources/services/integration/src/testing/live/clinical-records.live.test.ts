import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { createMedplumClinicalGateway } from "../../adapters/medplum/medplum-clinical-gateway.js";
import { buildApp } from "../../app.js";
import { PostgresClinicalAccessAuditRepository } from "../../database/clinical-access-audit-repository.js";
import { PostgresClinicalWriteIntentRepository } from "../../database/clinical-write-intent-repository.js";
import { PostgresSqlDatabase } from "../../database/encounter-note-repository.js";
import type { AuthenticatedPrincipal } from "../../domain/authorization.js";
import type { ClinicalWriteIntentRepository } from "../../ports/clinical-write-intent-repository.js";
import {
  liveIntegrationEnabled,
  requireLiveLabEnv,
} from "./aci0139-live-env.js";

function physician(
  tenantId: string,
  clinicId: string,
  practitionerRoleId: string,
): AuthenticatedPrincipal {
  return {
    id: "lab-physician-1",
    roleAssignments: [{ role: "DOCTOR", tenantId, clinicId, active: true }],
    clinicMemberships: [{ tenantId, clinicId, active: true }],
    clinicalQualifications: [
      {
        type: "PHYSICIAN",
        tenantId,
        clinicId,
        active: true,
        practitionerReference: `PractitionerRole/${practitionerRoleId}`,
      },
    ],
  };
}

function nurse(
  tenantId: string,
  clinicId: string,
  practitionerRoleId: string,
): AuthenticatedPrincipal {
  return {
    id: "lab-nurse-1",
    roleAssignments: [{ role: "NURSE", tenantId, clinicId, active: true }],
    clinicMemberships: [{ tenantId, clinicId, active: true }],
    clinicalQualifications: [
      {
        type: "REGISTERED_NURSE",
        tenantId,
        clinicId,
        active: true,
        practitionerReference: `PractitionerRole/${practitionerRoleId}`,
      },
    ],
  };
}

describe.skipIf(!liveIntegrationEnabled())(
  "ACI-0139 live Medplum + PostgreSQL clinical-records slice",
  () => {
    if (!liveIntegrationEnabled()) return;
    const env = requireLiveLabEnv();
    const pool = new Pool({ connectionString: env.databaseUrl });
    const database = new PostgresSqlDatabase(pool);
    const gateway = createMedplumClinicalGateway({
      baseUrl: env.medplumBaseUrl,
      clientId: env.medplumClientId,
      clientSecret: env.medplumClientSecret,
      patientNumberSystem: env.patientNumberSystem,
    });
    const writeIntentRepository = new PostgresClinicalWriteIntentRepository(
      database,
    );
    const accessAuditRepository = new PostgresClinicalAccessAuditRepository(
      database,
    );

    let patientId = "";
    let encounterId = "";

    function appFor(principal: AuthenticatedPrincipal) {
      return buildApp({
        clinicalGateway: gateway,
        clinicalRecordGateway: gateway,
        principalResolver: { resolve: async () => principal },
        clinicalAccessAuditRepository: accessAuditRepository,
        clinicalWriteIntentRepository: writeIntentRepository,
      });
    }

    beforeAll(async () => {
      await gateway.checkReady();
      const suffix = randomUUID().slice(0, 8);
      const patient = await gateway.registerPatient(
        { tenantId: env.tenantId, clinicId: env.clinicId },
        { name: `合成患者 ${suffix}`, phone: `1380000${suffix.slice(0, 4)}` },
        `patient-${suffix}`,
      );
      patientId = patient.id;
      const encounter = await gateway.startEncounter(
        { tenantId: env.tenantId, clinicId: env.clinicId },
        patientId,
        `encounter-${suffix}`,
      );
      encounterId = encounter.id;
    });

    afterAll(async () => {
      await pool.end();
    });

    it("records and reads a canonical temperature through real Medplum with care relationship", async () => {
      const app = appFor(
        physician(env.tenantId, env.clinicId, env.practitionerRoleId),
      );
      const measuredAt = new Date(Date.now() - 60_000).toISOString();
      const create = await app.inject({
        method: "POST",
        url: `/v1/encounters/${encounterId}/vital-signs`,
        headers: {
          "x-tenant-id": env.tenantId,
          "x-clinic-id": env.clinicId,
          "idempotency-key": `vital-${randomUUID()}`,
        },
        payload: {
          code: "8310-5",
          value: 36.5,
          unit: "Cel",
          effectiveDateTime: measuredAt,
        },
      });
      expect(create.statusCode).toBe(200);
      const created = create.json().data.item as {
        id: string;
        version: string;
        performerReference: string;
      };
      expect(created.performerReference).toBe(
        `PractitionerRole/${env.practitionerRoleId}`,
      );

      const listed = await app.inject({
        method: "GET",
        url: `/v1/patients/${patientId}/vital-signs`,
        headers: {
          "x-tenant-id": env.tenantId,
          "x-clinic-id": env.clinicId,
          "x-care-encounter-id": encounterId,
        },
      });
      expect(listed.statusCode).toBe(200);
      expect(
        (listed.json().data.items as Array<{ id: string }>).some(
          (item) => item.id === created.id,
        ),
      ).toBe(true);

      const amendedAt = new Date(Date.now() - 30_000).toISOString();
      const amend = await app.inject({
        method: "POST",
        url: `/v1/patients/${patientId}/vital-signs/${created.id}/corrections`,
        headers: {
          "x-tenant-id": env.tenantId,
          "x-clinic-id": env.clinicId,
          "x-care-encounter-id": encounterId,
          "idempotency-key": `amend-${randomUUID()}`,
          "if-match": `W/"${created.version}"`,
        },
        payload: {
          action: "AMEND",
          reasonCode: "DEVICE_ERROR",
          replacement: {
            code: "8310-5",
            value: 36.8,
            unit: "Cel",
            effectiveDateTime: amendedAt,
          },
        },
      });
      expect(amend.statusCode).toBe(200);
      expect(amend.json().data.item.version).not.toBe(created.version);
      await app.close();
    });

    it("returns NOT_ESTABLISHED then records an unconfirmed allergy without treating empty as NKA", async () => {
      const app = appFor(
        physician(env.tenantId, env.clinicId, env.practitionerRoleId),
      );
      const empty = await app.inject({
        method: "GET",
        url: `/v1/patients/${patientId}/allergies`,
        headers: {
          "x-tenant-id": env.tenantId,
          "x-clinic-id": env.clinicId,
          "x-care-encounter-id": encounterId,
        },
      });
      expect(empty.statusCode).toBe(200);
      expect(empty.json().data.establishment).toBe("NOT_ESTABLISHED");

      const created = await app.inject({
        method: "POST",
        url: `/v1/patients/${patientId}/allergies`,
        headers: {
          "x-tenant-id": env.tenantId,
          "x-clinic-id": env.clinicId,
          "idempotency-key": `allergy-${randomUUID()}`,
        },
        payload: {
          coding: [{ system: "http://snomed.info/sct", code: "227493005" }],
        },
      });
      expect(created.statusCode).toBe(200);
      const createdAllergy = created.json().data.item;
      expect(createdAllergy.verificationStatus).toBe("unconfirmed");
      expect(createdAllergy.version).not.toMatch(/^\d+$/);

      const nurseApp = appFor(
        nurse(env.tenantId, env.clinicId, env.practitionerRoleId),
      );
      const denied = await nurseApp.inject({
        method: "POST",
        url: `/v1/patients/${patientId}/allergies/${createdAllergy.id}/verify`,
        headers: {
          "x-tenant-id": env.tenantId,
          "x-clinic-id": env.clinicId,
          "idempotency-key": `verify-${randomUUID()}`,
        },
        payload: {
          action: "confirm",
          version: createdAllergy.version,
          reason: "复核",
        },
      });
      expect(denied.statusCode).toBe(403);
      expect(denied.json().error.code).toBe("PERMISSION_DENIED");

      const verified = await app.inject({
        method: "POST",
        url: `/v1/patients/${patientId}/allergies/${createdAllergy.id}/verify`,
        headers: {
          "x-tenant-id": env.tenantId,
          "x-clinic-id": env.clinicId,
          "idempotency-key": `verify-${randomUUID()}`,
        },
        payload: {
          action: "confirm",
          version: createdAllergy.version,
          reason: "医生复核确认",
        },
      });
      expect(verified.statusCode).toBe(200);
      expect(verified.json().data.item.verificationStatus).toBe("confirmed");
      expect(verified.json().data.item.version).not.toBe(
        createdAllergy.version,
      );

      const nurseHistory = await nurseApp.inject({
        method: "GET",
        url: `/v1/encounters/${encounterId}/clinical-history`,
        headers: {
          "x-tenant-id": env.tenantId,
          "x-clinic-id": env.clinicId,
        },
      });
      expect(nurseHistory.statusCode).toBe(403);
      expect(nurseHistory.json().error.code).toBe("PERMISSION_DENIED");

      const history = await app.inject({
        method: "GET",
        url: `/v1/encounters/${encounterId}/clinical-history`,
        headers: {
          "x-tenant-id": env.tenantId,
          "x-clinic-id": env.clinicId,
        },
      });
      expect(history.statusCode).toBe(200);
      expect(history.json().data.history.allergies.availability).toBe(
        "CONFIRMED_FACT",
      );
      expect(
        history
          .json()
          .data.history.allergies.items.some(
            (item: { id: string }) => item.id === createdAllergy.id,
          ),
      ).toBe(true);
      expect(history.json().data.history.conditions.availability).toBe(
        "NO_CONFIRMED_RECORD",
      );
      await app.close();
      await nurseApp.close();
    });

    it("does not leak patient existence across clinic scope", async () => {
      const app = appFor(
        physician("tenant-other", "clinic-other", env.practitionerRoleId),
      );
      const response = await app.inject({
        method: "GET",
        url: `/v1/patients/${patientId}/vital-signs`,
        headers: {
          "x-tenant-id": "tenant-other",
          "x-clinic-id": "clinic-other",
          "x-care-encounter-id": encounterId,
        },
      });
      expect(response.statusCode).toBe(404);
      expect(JSON.stringify(response.json())).not.toContain(patientId);

      const history = await app.inject({
        method: "GET",
        url: `/v1/encounters/${encounterId}/clinical-history`,
        headers: {
          "x-tenant-id": "tenant-other",
          "x-clinic-id": "clinic-other",
        },
      });
      expect(history.statusCode).toBe(404);
      expect(JSON.stringify(history.json())).not.toContain(patientId);
      await app.close();
    });

    it("fails closed with 503 when write-outcome audit cannot be persisted after a Medplum write", async () => {
      const failingWrites: ClinicalWriteIntentRepository = {
        begin: (input) => writeIntentRepository.begin(input),
        recordSuccess: async () => {
          throw new Error("synthetic audit outcome failure");
        },
        recordFailure: (input) => writeIntentRepository.recordFailure(input),
        markOutcomeUnknown: (input) =>
          writeIntentRepository.markOutcomeUnknown(input),
        listOutstanding: (input) =>
          writeIntentRepository.listOutstanding(input),
      };
      const app = buildApp({
        clinicalGateway: gateway,
        clinicalRecordGateway: gateway,
        principalResolver: {
          resolve: async () =>
            physician(env.tenantId, env.clinicId, env.practitionerRoleId),
        },
        clinicalAccessAuditRepository: accessAuditRepository,
        clinicalWriteIntentRepository: failingWrites,
      });
      const response = await app.inject({
        method: "POST",
        url: `/v1/encounters/${encounterId}/vital-signs`,
        headers: {
          "x-tenant-id": env.tenantId,
          "x-clinic-id": env.clinicId,
          "idempotency-key": `unknown-${randomUUID()}`,
        },
        payload: {
          code: "8310-5",
          value: 36.6,
          unit: "Cel",
          effectiveDateTime: new Date(Date.now() - 10_000).toISOString(),
        },
      });
      expect(response.statusCode).toBe(503);
      expect(response.json().error.code).toBe("CLINICAL_WRITE_OUTCOME_UNKNOWN");
      expect(JSON.stringify(response.json())).not.toMatch(/36\.6|Cel|8310-5/);
      await app.close();
    });
  },
);
