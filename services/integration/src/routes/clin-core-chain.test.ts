import type { Patient, Encounter } from "@medplum/fhirtypes";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "../database/encounter-note-repository.js";
import type {
  PatientConfirmationIssueInput,
  PatientConfirmationEncounterBindingInput,
} from "../domain/patient-confirmation.js";
import type {
  AuthenticatedPrincipal,
  ClinicRole,
} from "../domain/authorization.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { MedplumTransport } from "../adapters/medplum/medplum-clinical-gateway.js";
import { describe, it, expect, vi } from "vitest";
import { buildApp } from "../app.js";
import { PostgresPatientConfirmationGate } from "../database/patient-confirmation-gate.js";
import { PostgresPatientConfirmationAuditRepository } from "../database/patient-confirmation-audit-repository.js";
import { MedplumClinicalGateway } from "../adapters/medplum/medplum-clinical-gateway.js";
const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const headers = {
  "x-tenant-id": scope.tenantId,
  "x-clinic-id": scope.clinicId,
};
const receipt = "123e4567-e89b-42d3-a456-426614174000";
function principal(
  role: ClinicRole = "DOCTOR",
  qualified = true,
): AuthenticatedPrincipal {
  return {
    id: "reviewer-synthetic",
    roleAssignments: [{ role, ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: qualified
      ? [{ type: "PHYSICIAN", ...scope, active: true }]
      : [],
  };
}
function gateway() {
  return {
    checkReady: vi.fn(),
    getPatientCandidate: vi.fn(async () => ({
      id: "synthetic-p1",
      displayName: "Synthetic",
      matchedBy: [],
      requiresHumanConfirmation: true,
    })),
    startEncounter: vi.fn(async () => ({
      id: "synthetic-e1",
      patientId: "synthetic-p1",
      status: "in-progress" as const,
      startedAt: new Date().toISOString(),
    })),
    searchPatientCandidates: vi.fn(async () => []),
    registerPatient: vi.fn(),
    getEncounter: vi.fn(),
    getDoctorWorkspace: vi.fn(),
  };
}
function db() {
  const rows: Record<string, unknown>[] = [];
  const auditRows: Record<string, unknown>[] = [];
  let auditFails = false;
  const d: TransactionalSqlExecutor & {
    rows: typeof rows;
    auditRows: typeof auditRows;
    setAuditFail: (x: boolean) => boolean;
  } = {
    rows,
    auditRows,
    setAuditFail: (x: boolean) => (auditFails = x),
    query: async <Row>(sql: string, v: readonly unknown[]) => ({
      rows: (await execute(sql, v)).rows as Row[],
    }),
    transaction: async <T>(
      fn: (transaction: SqlExecutor) => Promise<T>,
    ): Promise<T> => {
      const before = structuredClone(rows);
      const beforeAudit = structuredClone(auditRows);
      try {
        return await fn(d);
      } catch (error) {
        rows.splice(0, rows.length, ...before);
        auditRows.splice(0, auditRows.length, ...beforeAudit);
        throw error;
      }
    },
  };
  async function execute(
    sql: string,
    v: readonly unknown[],
  ): Promise<{ rows: unknown[] }> {
    if (sql.includes("AND id <> $5"))
      return {
        rows: rows.filter(
          (r) =>
            r.tenant_id === v[0] &&
            r.clinic_id === v[1] &&
            r.actor_id === v[2] &&
            r.patient_id === v[3] &&
            r.encounter_idempotency_key_hash &&
            r.encounter_id === null &&
            r.id !== v[4],
        ),
      };
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
    if (
      sql.includes(
        "INSERT INTO patient_confirmation_reconciliation_audit_event",
      )
    ) {
      if (auditFails) throw Error("injected audit failure");
      return { rows: [] };
    }
    if (sql.includes("INSERT INTO patient_confirmation_audit_event")) {
      if (auditFails) throw Error("injected audit failure");
      auditRows.push({
        id: v[0],
        tenant_id: v[1],
        clinic_id: v[2],
        event_type: v[3],
        actor_id: v[4],
        patient_id: v[6],
        confirmation_id: v[7],
      });
      return { rows: [] };
    }
    if (sql.includes("SELECT id FROM patient_confirmation_audit_event"))
      return {
        rows: auditRows.filter(
          (a) =>
            a.tenant_id === v[0] &&
            a.clinic_id === v[1] &&
            a.confirmation_id === v[2] &&
            a.actor_id === v[3] &&
            a.patient_id === v[4] &&
            a.event_type ===
              (sql.includes(
                "event_type = 'PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST'",
              )
                ? "PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST"
                : "PATIENT_CONFIRMATION_RECORDED"),
        ),
      };
    if (sql.includes("SELECT id, patient_id, actor_id"))
      return {
        rows: rows.filter(
          (r) =>
            r.tenant_id === v[0] &&
            r.clinic_id === v[1] &&
            r.encounter_idempotency_key_hash === v[2],
        ),
      };
    if (sql.includes("SELECT") && sql.includes("issue_key_hash"))
      return {
        rows: rows.filter(
          (r) =>
            r.tenant_id === v[0] &&
            r.clinic_id === v[1] &&
            r.issue_key_hash === v[2] &&
            (!sql.includes("AND EXISTS") ||
              auditRows.some(
                (a) =>
                  a.confirmation_id === r.id &&
                  a.event_type === "PATIENT_CONFIRMATION_RECORDED",
              )),
        ),
      };
    if (sql.includes("SELECT"))
      return {
        rows: rows.filter(
          (r) => r.tenant_id === v[0] && r.clinic_id === v[1] && r.id === v[2],
        ),
      };
    if (sql.includes("INSERT INTO patient_confirmation_receipt")) {
      rows.push({
        id: v[0],
        tenant_id: v[1],
        clinic_id: v[2],
        actor_id: v[3],
        patient_id: v[4],
        issue_key_hash: v[5],
        expires_at: v[6],
        encounter_idempotency_key_hash: null,
        encounter_id: null,
        appointment_idempotency_key_hash: null,
        appointment_id: null,
      });
      return { rows: [] };
    }
    if (sql.includes("SET encounter_idempotency_key_hash")) {
      rows.find((r) => r.id === v[3])!.encounter_idempotency_key_hash = v[0];
      return { rows: [] };
    }
    if (sql.includes("SET encounter_id")) {
      const r = rows.find((r) => r.id === v[3]);
      if (r) r.encounter_id = v[0];
      return { rows: r ? [{ id: r.id }] : [] };
    }
    throw Error("unhandled review fake SQL " + sql);
  }
  return d;
}
async function seedBinding(
  gate: PostgresPatientConfirmationGate,
  input: PatientConfirmationEncounterBindingInput,
) {
  return gate.withAuditTransaction(async (g, a) => {
    await g.bindToEncounter(input);
    await a.recordEncounterBinding({
      ...input,
      actorRole: "DOCTOR",
      correlationId: "seed-binding",
    });
  });
}
async function seedConfirmation(
  gate: PostgresPatientConfirmationGate,
  input: PatientConfirmationIssueInput,
) {
  return gate.withAuditTransaction(async (g, a) => {
    const receipt = await g.issue(input);
    await a.recordConfirmation({
      ...input,
      confirmationId: receipt.id,
      actorRole: "DOCTOR",
      correlationId: "seed-correlation",
    });
    return receipt;
  });
}
function make(
  d: TransactionalSqlExecutor,
  role: ClinicRole = "DOCTOR",
  qualified = true,
  g = gateway(),
) {
  const gate = new PostgresPatientConfirmationGate(d);
  const app = buildApp({
    clinicalGateway: g as ClinicalGateway,
    principalResolver: {
      resolve: async () => principal(role, qualified),
    },
    patientConfirmationGate: gate,
    patientConfirmationAuditRepository:
      new PostgresPatientConfirmationAuditRepository(d),
  });
  return { app, gate, g };
}

describe("CLIN-CORE production-chain regression from VR-028501", () => {
  for (const key of ["review-confirm-1", "equivalent-confirm-37"])
    it("audit failure rolls back issued receipt " + key, async () => {
      const d = db();
      d.setAuditFail(true);
      const { app } = make(d);
      try {
        const r = await app.inject({
          method: "POST",
          url: "/v1/patients/synthetic-p1/confirm",
          headers: { ...headers, "idempotency-key": key },
        });
        expect(r.statusCode).toBe(503);
        expect(d.rows.length).toBe(0);
      } finally {
        await app.close();
      }
    });
  it("binding audit failure rolls back binding and allows new request", async () => {
    const d = db();
    const { app, gate, g } = make(d);
    try {
      await seedConfirmation(gate, {
        context: scope,
        patientId: "synthetic-p1",
        actorId: "reviewer-synthetic",
        idempotencyKey: "review-confirm-2",
        confirmationId: receipt,
      });
      d.setAuditFail(true);
      const r = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: { ...headers, "idempotency-key": "review-enc-2" },
        payload: { patientId: "synthetic-p1", confirmationId: receipt },
      });
      expect(r.statusCode).toBe(503);
      expect(d.rows[0]!.encounter_idempotency_key_hash).toBeNull();
      expect(g.startEncounter).not.toHaveBeenCalled();
      d.setAuditFail(false);
      await expect(
        gate.bindToEncounter({
          context: scope,
          patientId: "synthetic-p1",
          actorId: "reviewer-synthetic",
          confirmationId: receipt,
          encounterIdempotencyKey: "new-key",
        }),
      ).resolves.toBeUndefined();
    } finally {
      await app.close();
    }
  });
  for (const [role, qualified] of [
    ["NURSE", false],
    ["CLINIC_ADMIN", false],
    ["DOCTOR", false],
  ] as const)
    it("existing registration-role contract: " + role, async () => {
      const d = db();
      const { app, gate } = make(d, role, qualified);
      try {
        await seedConfirmation(gate, {
          context: scope,
          patientId: "synthetic-p1",
          actorId: "reviewer-synthetic",
          idempotencyKey: "role-confirm",
          confirmationId: receipt,
        });
        const r = await app.inject({
          method: "POST",
          url: "/v1/encounters",
          headers: { ...headers, "idempotency-key": "role-enc" },
          payload: { patientId: "synthetic-p1", confirmationId: receipt },
        });
        expect(r.statusCode).toBe(200);
      } finally {
        await app.close();
      }
    });
  for (const tag of ["tenant-b:clinic-b", "tenant-a:clinic-b"])
    it("search rejects out-of-scope provider Patient " + tag, async () => {
      let query: Record<string, string | number> | undefined;
      const transport: Pick<MedplumTransport, "searchPatients"> = {
        searchPatients: async (q: Record<string, string | number>) => {
          query = q;
          return [
            {
              resourceType: "Patient",
              id: "outside-scope",
              name: [{ text: "Synthetic Outside" }],
              meta: {
                tag: [
                  {
                    system: "https://ai-clinic.local/fhir/tag/clinic-scope",
                    code: tag,
                  },
                ],
              },
            },
          ];
        },
      };
      const g = new MedplumClinicalGateway(
        transport as MedplumTransport,
        "review",
      );
      await expect(
        g.searchPatientCandidates(scope, { name: "Synthetic" }),
      ).rejects.toMatchObject({ code: "CLINICAL_PLATFORM_RESPONSE_INVALID" });
      expect(query?._tag).toContain("tenant-a:clinic-a");
    });
  it("same encounter key for different patient is a conflict", async () => {
    const patients: Record<string, Patient & { id: string }> = {
      p1: {
        resourceType: "Patient",
        id: "p1",
        meta: {
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
        },
      },
      p2: {
        resourceType: "Patient",
        id: "p2",
        meta: {
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
        },
      },
    };
    let stored: (Encounter & { id: string }) | undefined;
    const t: Pick<
      MedplumTransport,
      "readPatient" | "conditionalCreateEncounter"
    > = {
      readPatient: async (id: string) => patients[id]!,
      conditionalCreateEncounter: async (e: Encounter) =>
        stored ?? (stored = { ...e, id: "first-encounter" }),
    };
    const g = new MedplumClinicalGateway(t as MedplumTransport, "review");
    await g.startEncounter(scope, "p1", "same-operation-key");
    await expect(
      g.startEncounter(scope, "p2", "same-operation-key"),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(stored?.subject?.reference).toBe("Patient/p1");
  });
  it("attachment failure preserves an unknown outcome", async () => {
    const d = db();
    const { app, gate, g } = make(d);
    try {
      await seedConfirmation(gate, {
        context: scope,
        patientId: "synthetic-p1",
        actorId: "reviewer-synthetic",
        idempotencyKey: "attach-confirm",
        confirmationId: receipt,
      });
      vi.spyOn(gate, "attachBoundEncounter").mockRejectedValue(
        Error("injected attach failure"),
      );
      const r = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: { ...headers, "idempotency-key": "attach-enc" },
        payload: { patientId: "synthetic-p1", confirmationId: receipt },
      });
      expect(r.statusCode).toBe(503);
      expect(r.json().error.code).toBe("ENCOUNTER_START_OUTCOME_UNKNOWN");
      expect(d.rows[0]!.encounter_id).toBeNull();
      expect(g.startEncounter).toHaveBeenCalledOnce();
    } finally {
      await app.close();
    }
  });
});
// The failure-injection SQL adapter above exercises production SQL repositories;
// these tests additionally verify recovery never creates a new external resource.
describe("CLIN-CORE recovery authorization and same-operation replay", () => {
  it("rejects a legacy unaudited receipt even if its UUID is known", async () => {
    const d = db();
    const { app, gate, g } = make(d);
    try {
      await gate.issue({
        context: scope,
        patientId: "synthetic-p1",
        actorId: "reviewer-synthetic",
        idempotencyKey: "legacy-confirm",
        confirmationId: receipt,
      });
      const r = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: { ...headers, "idempotency-key": "legacy-enc" },
        payload: { patientId: "synthetic-p1", confirmationId: receipt },
      });
      expect(r.statusCode).toBe(409);
      expect(g.startEncounter).not.toHaveBeenCalled();
      expect(d.rows[0]!.encounter_idempotency_key_hash).toBeNull();
    } finally {
      await app.close();
    }
  });
  it("reconciles FHIR success after attach failure without a second FHIR create", async () => {
    const d = db();
    const g = {
      ...gateway(),
      findStartedEncounter: vi.fn(async () => ({
        id: "synthetic-e1",
        patientId: "synthetic-p1",
        status: "in-progress" as const,
        startedAt: "2026-09-27T00:00:00Z",
      })),
    };
    const { app, gate } = make(d, "DOCTOR", true, g);
    try {
      await seedConfirmation(gate, {
        context: scope,
        patientId: "synthetic-p1",
        actorId: "reviewer-synthetic",
        idempotencyKey: "recover-confirm",
        confirmationId: receipt,
      });
      const spy = vi
        .spyOn(gate, "attachBoundEncounter")
        .mockRejectedValueOnce(Error("attach fault"));
      const r = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: { ...headers, "idempotency-key": "recover-enc" },
        payload: { patientId: "synthetic-p1", confirmationId: receipt },
      });
      expect(r.statusCode).toBe(503);
      spy.mockRestore();
      const recovered = await app.inject({
        method: "POST",
        url: "/v1/encounters/start/reconcile",
        headers: { ...headers, "idempotency-key": "recover-enc" },
        payload: { patientId: "synthetic-p1", confirmationId: receipt },
      });
      expect(recovered.statusCode).toBe(200);
      expect(recovered.json().data.status).toBe("SUCCEEDED");
      expect(d.rows[0]!.encounter_id).toBe("synthetic-e1");
      expect(g.startEncounter).toHaveBeenCalledTimes(1);
      expect(g.findStartedEncounter).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });
  it("read-only absence does not create an Encounter and preserves binding for original-key retry", async () => {
    const d = db();
    const g = {
      ...gateway(),
      findStartedEncounter: vi.fn(async () => undefined),
    };
    const { app, gate } = make(d, "DOCTOR", true, g);
    try {
      await seedConfirmation(gate, {
        context: scope,
        patientId: "synthetic-p1",
        actorId: "reviewer-synthetic",
        idempotencyKey: "absent-confirm",
        confirmationId: receipt,
      });
      await seedBinding(gate, {
        context: scope,
        patientId: "synthetic-p1",
        actorId: "reviewer-synthetic",
        confirmationId: receipt,
        encounterIdempotencyKey: "absent-enc",
      });
      const r = await app.inject({
        method: "POST",
        url: "/v1/encounters/start/reconcile",
        headers: { ...headers, "idempotency-key": "absent-enc" },
        payload: { patientId: "synthetic-p1", confirmationId: receipt },
      });
      expect(r.statusCode).toBe(200);
      expect(r.json().data.status).toBe("CONFIRMED_ABSENT");
      expect(g.startEncounter).not.toHaveBeenCalled();
      expect(d.rows[0]!.encounter_idempotency_key_hash).toBeTruthy();
    } finally {
      await app.close();
    }
  });
  for (const mutate of [
    { patientId: "different-patient" },
    { headers: { ...headers, "x-clinic-id": "clinic-b" } },
    { key: "different-operation-key" },
  ])
    it(
      "blocks equivalent recovery scope/patient/key mismatches " +
        JSON.stringify(mutate),
      async () => {
        const d = db();
        const g = {
          ...gateway(),
          findStartedEncounter: vi.fn(async () => undefined),
        };
        const { app, gate } = make(d, "DOCTOR", true, g);
        try {
          await seedConfirmation(gate, {
            context: scope,
            patientId: "synthetic-p1",
            actorId: "reviewer-synthetic",
            idempotencyKey: "scope-confirm",
            confirmationId: receipt,
          });
          await seedBinding(gate, {
            context: scope,
            patientId: "synthetic-p1",
            actorId: "reviewer-synthetic",
            confirmationId: receipt,
            encounterIdempotencyKey: "scope-enc",
          });
          const r = await app.inject({
            method: "POST",
            url: "/v1/encounters/start/reconcile",
            headers: {
              ...("headers" in mutate ? mutate.headers : headers),
              "idempotency-key": "key" in mutate ? mutate.key : "scope-enc",
            },
            payload: {
              patientId:
                "patientId" in mutate ? mutate.patientId : "synthetic-p1",
              confirmationId: receipt,
            },
          });
          expect([403, 409]).toContain(r.statusCode);
          expect(g.findStartedEncounter).not.toHaveBeenCalled();
          expect(g.startEncounter).not.toHaveBeenCalled();
        } finally {
          await app.close();
        }
      },
    );
  it("fails recovery closed on reconciliation audit failure", async () => {
    const d = db();
    const g = {
      ...gateway(),
      findStartedEncounter: vi.fn(async () => ({
        id: "synthetic-e1",
        patientId: "synthetic-p1",
        status: "in-progress" as const,
        startedAt: "2026-09-27T00:00:00Z",
      })),
    };
    const { app, gate } = make(d, "DOCTOR", true, g);
    try {
      await seedConfirmation(gate, {
        context: scope,
        patientId: "synthetic-p1",
        actorId: "reviewer-synthetic",
        idempotencyKey: "audit-confirm",
        confirmationId: receipt,
      });
      await seedBinding(gate, {
        context: scope,
        patientId: "synthetic-p1",
        actorId: "reviewer-synthetic",
        confirmationId: receipt,
        encounterIdempotencyKey: "audit-enc",
      });
      d.setAuditFail(true);
      const r = await app.inject({
        method: "POST",
        url: "/v1/encounters/start/reconcile",
        headers: { ...headers, "idempotency-key": "audit-enc" },
        payload: { patientId: "synthetic-p1", confirmationId: receipt },
      });
      expect(r.statusCode).toBe(503);
      expect(r.json().data).toBeUndefined();
      expect(d.rows[0]!.encounter_id).toBeNull();
    } finally {
      await app.close();
    }
  });
  it("keeps SQL commit-unknown distinct from definite rollback", async () => {
    const d = db();
    let transactions = 0;
    const original = d.transaction;
    d.transaction = async <T>(
      fn: (transaction: SqlExecutor) => Promise<T>,
    ): Promise<T> => {
      const result = await original(fn);
      if (++transactions === 1)
        throw Object.assign(Error("commit reply lost"), {
          code: "SQL_COMMIT_OUTCOME_UNKNOWN",
        });
      return result;
    };
    const { app } = make(d);
    try {
      const r = await app.inject({
        method: "POST",
        url: "/v1/patients/synthetic-p1/confirm",
        headers: { ...headers, "idempotency-key": "unknown-confirm" },
      });
      expect(r.statusCode).toBe(503);
      expect(r.json().error.code).toBe("PATIENT_CONFIRMATION_OUTCOME_UNKNOWN");
      expect(d.rows.length).toBe(1);
      const recovered = await app.inject({
        method: "POST",
        url: "/v1/patients/synthetic-p1/confirm/reconcile",
        headers: { ...headers, "idempotency-key": "unknown-confirm" },
      });
      expect(recovered.statusCode).toBe(200);
      expect(recovered.json().data.confirmation.id).toBe(d.rows[0]!.id);
      expect(d.rows.length).toBe(1);
    } finally {
      await app.close();
    }
  });
  it("returns original operation after receipt TTL without authorizing a different key", async () => {
    const d = db();
    const gate = new PostgresPatientConfirmationGate(d);
    await seedConfirmation(gate, {
      context: scope,
      patientId: "synthetic-p1",
      actorId: "reviewer-synthetic",
      idempotencyKey: "ttl-confirm",
      confirmationId: receipt,
    });
    const binding = {
      context: scope,
      patientId: "synthetic-p1",
      actorId: "reviewer-synthetic",
      confirmationId: receipt,
      encounterIdempotencyKey: "ttl-original",
    };
    await gate.bindToEncounter(binding);
    d.rows[0]!.expires_at = new Date("2000-01-01T00:00:00Z");
    await expect(gate.bindToEncounter(binding)).resolves.toBeUndefined();
    await expect(
      gate.bindToEncounter({
        ...binding,
        encounterIdempotencyKey: "ttl-different",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_REQUIRED" });
  });
});
describe("CLIN-CORE unresolved operation invariants", () => {
  for (const foundId of [undefined, "different-e"])
    it(`keeps unknown when platform disagrees with attached reference ${foundId ?? "absent"}`, async () => {
      const d = db();
      const g = {
        ...gateway(),
        findStartedEncounter: vi.fn(async () =>
          foundId
            ? {
                id: foundId,
                patientId: "synthetic-p1",
                status: "in-progress" as const,
                startedAt: "2026-09-27T00:00:00Z",
              }
            : undefined,
        ),
      };
      const { app, gate } = make(d, "DOCTOR", true, g);
      try {
        await seedConfirmation(gate, {
          context: scope,
          patientId: "synthetic-p1",
          actorId: "reviewer-synthetic",
          idempotencyKey: "attached-confirm",
          confirmationId: receipt,
        });
        await seedBinding(gate, {
          context: scope,
          patientId: "synthetic-p1",
          actorId: "reviewer-synthetic",
          confirmationId: receipt,
          encounterIdempotencyKey: "attached-operation",
        });
        d.rows[0]!.encounter_id = "original-e";
        const r = await app.inject({
          method: "POST",
          url: "/v1/encounters/start/reconcile",
          headers: { ...headers, "idempotency-key": "attached-operation" },
          payload: { patientId: "synthetic-p1", confirmationId: receipt },
        });
        expect(r.statusCode).toBe(503);
        expect(r.json().error.code).toBe("ENCOUNTER_START_OUTCOME_UNKNOWN");
        expect(d.rows[0]!.encounter_id).toBe("original-e");
        expect(g.startEncounter).not.toHaveBeenCalled();
      } finally {
        await app.close();
      }
    });
  it("does not recover a historical binding without its original binding audit", async () => {
    const d = db();
    const g = { ...gateway(), findStartedEncounter: vi.fn() };
    const { app, gate } = make(d, "DOCTOR", true, g);
    try {
      await seedConfirmation(gate, {
        context: scope,
        patientId: "synthetic-p1",
        actorId: "reviewer-synthetic",
        idempotencyKey: "legacy-bound-confirm",
        confirmationId: receipt,
      });
      await gate.bindToEncounter({
        context: scope,
        patientId: "synthetic-p1",
        actorId: "reviewer-synthetic",
        confirmationId: receipt,
        encounterIdempotencyKey: "legacy-bound-operation",
      });
      const r = await app.inject({
        method: "POST",
        url: "/v1/encounters/start/reconcile",
        headers: { ...headers, "idempotency-key": "legacy-bound-operation" },
        payload: { patientId: "synthetic-p1", confirmationId: receipt },
      });
      expect(r.statusCode).toBe(409);
      expect(g.findStartedEncounter).not.toHaveBeenCalled();
      expect(g.startEncounter).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
  it("blocks a new receipt and new key while the same actor/patient original operation is unknown", async () => {
    const d = db();
    const { app, gate, g } = make(d);
    try {
      const original = {
        context: scope,
        patientId: "synthetic-p1",
        actorId: "reviewer-synthetic",
        idempotencyKey: "pending-confirm",
        confirmationId: receipt,
      };
      await seedConfirmation(gate, original);
      await seedBinding(gate, {
        ...original,
        encounterIdempotencyKey: "pending-operation",
      });
      const newReceipt = "123e4567-e89b-42d3-a456-426614174001";
      await seedConfirmation(gate, {
        ...original,
        idempotencyKey: "new-confirmation",
        confirmationId: newReceipt,
      });
      const r = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: { ...headers, "idempotency-key": "blind-new-operation" },
        payload: { patientId: "synthetic-p1", confirmationId: newReceipt },
      });
      expect(r.statusCode).toBe(409);
      expect(r.json().error.code).toBe("ENCOUNTER_START_OUTCOME_UNKNOWN");
      expect(g.startEncounter).not.toHaveBeenCalled();
      expect(d.rows[1]!.encounter_idempotency_key_hash).toBeNull();
    } finally {
      await app.close();
    }
  });
});
describe("CLIN-CORE post-binding failures retain original operation", () => {
  for (const code of ["IDEMPOTENCY_CONFLICT", "PATIENT_NOT_FOUND"])
    it(code, async () => {
      const d = db();
      const { app, gate, g } = make(d);
      try {
        await seedConfirmation(gate, {
          context: scope,
          patientId: "synthetic-p1",
          actorId: "reviewer-synthetic",
          idempotencyKey: "post-binding-confirm",
          confirmationId: receipt,
        });
        g.startEncounter.mockRejectedValue(
          Object.assign(Error("synthetic provider failure"), { code }),
        );
        const r = await app.inject({
          method: "POST",
          url: "/v1/encounters",
          headers: { ...headers, "idempotency-key": "post-binding-operation" },
          payload: { patientId: "synthetic-p1", confirmationId: receipt },
        });
        expect(r.statusCode).toBe(503);
        expect(r.json().error.code).toBe("ENCOUNTER_START_OUTCOME_UNKNOWN");
        expect(d.rows[0]!.encounter_idempotency_key_hash).toBeTruthy();
        expect(g.startEncounter).toHaveBeenCalledOnce();
      } finally {
        await app.close();
      }
    });
});
