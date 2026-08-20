import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import type { FastifyServerOptions } from "fastify";
import { OPERATIONAL_LOG_REDACTION_PATHS, buildApp } from "../app.js";
import { PostgresSqlDatabase } from "../database/encounter-note-repository.js";
import { PostgresPrescriptionDraftRepository } from "../database/prescription-draft-repository.js";
import { emitOperationalLog } from "./operational-logger.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

function createLogCapture() {
  const stream = new PassThrough();
  let output = "";
  stream.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  return {
    logger: {
      level: "info",
      stream,
    } as unknown as FastifyServerOptions["logger"],
    records: () =>
      output
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
    raw: () => output,
  };
}

function createClinicalGateway(
  overrides: Partial<ClinicalGateway> = {},
): ClinicalGateway {
  return {
    checkReady: async () => undefined,
    searchPatientCandidates: async () => [],
    registerPatient: async () => {
      throw new Error("Not used");
    },
    startEncounter: async () => {
      throw new Error("Not used");
    },
    getEncounter: async () => ({
      id: "encounter-synthetic",
      patientId: "patient-synthetic",
      status: "in-progress" as const,
      startedAt: "2026-08-20T00:00:00.000Z",
    }),
    getDoctorWorkspace: async () => {
      throw new Error("Not used");
    },
    ...overrides,
  };
}

const clinician: PrincipalResolver = {
  resolve: async () => ({
    id: "clinician-synthetic",
    roles: ["CLINICIAN"],
    tenantId: "tenant-synthetic",
    clinicIds: ["clinic-synthetic"],
  }),
};

function createPrescriptionRepository(): PrescriptionDraftRepository {
  return {
    findDraft: async () => undefined,
    saveDraft: async (input) => ({
      id: "prescription-draft-synthetic",
      encounterId: input.encounterId,
      patientId: input.patientId,
      status: "draft" as const,
      version: 1,
      authorId: input.authorId,
      items: input.draft.items,
      updatedAt: "2026-08-20T00:00:00.000Z",
    }),
  };
}

describe("operational logging", () => {
  it("treats operational logger output failure as best-effort", () => {
    const failingLogger = {
      debug: () => {
        throw new Error("logger unavailable");
      },
      info: () => {
        throw new Error("logger unavailable");
      },
      warn: () => {
        throw new Error("logger unavailable");
      },
      error: () => {
        throw new Error("logger unavailable");
      },
    };

    expect(() =>
      emitOperationalLog(
        failingLogger as never,
        "info",
        "http.request.completed",
        { correlation_id: "trace-best-effort" },
      ),
    ).not.toThrow();
  });

  it("declares explicit Pino redaction paths for direct and request-scoped secrets", () => {
    expect(OPERATIONAL_LOG_REDACTION_PATHS).toEqual(
      expect.arrayContaining([
        "req.headers.authorization",
        "req.headers.cookie",
        "headers.authorization",
        "headers.cookie",
        "authorization",
        "cookie",
        "access_token",
        "refresh_token",
        "client_secret",
        "password",
        "DATABASE_URL",
      ]),
    );
  });

  it("emits correlated lifecycle events and does not log authorization or cookies", async () => {
    const capture = createLogCapture();
    const app = buildApp({ logger: capture.logger, environment: "test" });

    const response = await app.inject({
      method: "GET",
      url: "/health/live?diagnostic=synthetic",
      headers: {
        "x-correlation-id": "trace-lifecycle-synthetic",
        authorization: "Bearer do-not-log-this-token",
        cookie: "session=do-not-log-this-cookie",
      },
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    const records = capture.records();
    expect(records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: "http.request.started",
          correlation_id: "trace-lifecycle-synthetic",
          request_id: "trace-lifecycle-synthetic",
          method: "GET",
          route: "/health/live",
          service: "clinic-integration",
          environment: "test",
        }),
        expect.objectContaining({
          event: "http.request.completed",
          correlation_id: "trace-lifecycle-synthetic",
          status_code: 200,
          duration_ms: expect.any(Number),
        }),
      ]),
    );
    expect(capture.raw()).not.toContain("do-not-log-this-token");
    expect(capture.raw()).not.toContain("do-not-log-this-cookie");
  });

  it("logs prescription events using hashes and safety counts without prescription text", async () => {
    const capture = createLogCapture();
    const app = buildApp({
      logger: capture.logger,
      environment: "test",
      clinicalGateway: createClinicalGateway(),
      prescriptionDraftRepository: createPrescriptionRepository(),
      principalResolver: clinician,
    });

    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-synthetic/prescription-draft",
      headers: {
        "x-correlation-id": "trace-prescription-synthetic",
        "x-tenant-id": "tenant-synthetic",
        "x-clinic-id": "clinic-synthetic",
        "idempotency-key": "idempotency-synthetic",
      },
      payload: {
        items: [
          {
            id: "item-synthetic",
            medicationName: "SYNTHETIC_MEDICATION_TEXT_MUST_NOT_LOG",
            instructions: "SYNTHETIC_INSTRUCTIONS_MUST_NOT_LOG",
          },
        ],
      },
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    const records = capture.records();
    expect(records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: "prescription_draft.save.completed",
          correlation_id: "trace-prescription-synthetic",
          tenant_id: "tenant-synthetic",
          clinic_id: "clinic-synthetic",
          encounter_ref_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
          patient_ref_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
        expect.objectContaining({
          event: "prescription_safety.evaluated",
          correlation_id: "trace-prescription-synthetic",
          blocking_count: 2,
          warning_count: 1,
          not_available_count: 3,
        }),
      ]),
    );
    expect(capture.raw()).not.toContain(
      "SYNTHETIC_MEDICATION_TEXT_MUST_NOT_LOG",
    );
    expect(capture.raw()).not.toContain("SYNTHETIC_INSTRUCTIONS_MUST_NOT_LOG");
  });

  it("emits database and HTTP failure events with one correlation id when PostgreSQL is unavailable", async () => {
    const capture = createLogCapture();
    const unavailableDatabase = new PostgresSqlDatabase({
      connect: async () => {
        throw new Error(
          "postgres://clinic_proof:DO_NOT_LOG_DATABASE_PASSWORD@127.0.0.1:55432/clinic_proof",
        );
      },
    } as never);
    const app = buildApp({
      logger: capture.logger,
      environment: "test",
      clinicalGateway: createClinicalGateway(),
      prescriptionDraftRepository: new PostgresPrescriptionDraftRepository(
        unavailableDatabase,
      ),
      principalResolver: clinician,
    });
    unavailableDatabase.setOperationalLogger(app.log);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-synthetic/prescription-draft",
      headers: {
        "x-correlation-id": "trace-postgres-unavailable",
        "x-tenant-id": "tenant-synthetic",
        "x-clinic-id": "clinic-synthetic",
      },
    });
    await app.close();

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({
      error: {
        code: "INTERNAL_ERROR",
        correlationId: "trace-postgres-unavailable",
      },
    });
    expect(capture.records()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: "database.operation.failed",
          correlation_id: "trace-postgres-unavailable",
          request_id: "trace-postgres-unavailable",
          operation: "connect",
          error_code: "DATABASE_OPERATION_FAILED",
        }),
        expect.objectContaining({
          event: "http.request.failed",
          correlation_id: "trace-postgres-unavailable",
          request_id: "trace-postgres-unavailable",
          error_code: "INTERNAL_ERROR",
        }),
      ]),
    );
    expect(capture.raw()).not.toContain("DO_NOT_LOG_DATABASE_PASSWORD");
  });

  it("returns a correlation id in the error envelope and emits an ERROR lifecycle event", async () => {
    const capture = createLogCapture();
    const app = buildApp({
      logger: capture.logger,
      clinicalGateway: createClinicalGateway({
        getEncounter: async () => {
          throw new Error("synthetic internal failure");
        },
      }),
      prescriptionDraftRepository: createPrescriptionRepository(),
      principalResolver: clinician,
    });

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-synthetic/prescription-draft",
      headers: {
        "x-correlation-id": "trace-internal-synthetic",
        "x-tenant-id": "tenant-synthetic",
        "x-clinic-id": "clinic-synthetic",
      },
    });
    await app.close();

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({
      error: {
        code: "INTERNAL_ERROR",
        correlationId: "trace-internal-synthetic",
      },
    });
    expect(capture.records()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: "http.request.failed",
          correlation_id: "trace-internal-synthetic",
          status_code: 500,
          error_code: "INTERNAL_ERROR",
        }),
      ]),
    );
  });
});
