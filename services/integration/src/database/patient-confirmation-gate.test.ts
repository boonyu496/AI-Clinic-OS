import type { PatientConfirmationIssueInput } from "../domain/patient-confirmation.js";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresPatientConfirmationGate } from "./patient-confirmation-gate.js";

interface StoredReceipt {
  id: string;
  tenant_id: string;
  clinic_id: string;
  actor_id: string;
  patient_id: string;
  issue_key_hash: string;
  encounter_idempotency_key_hash: string | null;
  encounter_id: string | null;
  appointment_idempotency_key_hash: string | null;
  appointment_id: string | null;
  expires_at: Date;
}

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function createFakeDatabase(): TransactionalSqlExecutor {
  const rows: StoredReceipt[] = [];
  const confirmed = new Set<string>();

  const executor: TransactionalSqlExecutor = {
    async query<Row>(text: string, values: readonly unknown[]) {
      const sql = text.replace(/\s+/g, " ");
      if (sql.includes("INSERT INTO patient_confirmation_audit_event")) {
        if (values[3] === "PATIENT_CONFIRMATION_RECORDED")
          confirmed.add(values[7] as string);
        return { rows: [] };
      }
      if (sql.includes("SELECT id FROM patient_confirmation_audit_event"))
        return {
          rows: confirmed.has(values[2] as string)
            ? ([{ id: "audit-1" }] as Row[])
            : [],
        };

      if (sql.includes("AND id <> $5"))
        return {
          rows: rows.filter(
            (row) =>
              row.tenant_id === values[0] &&
              row.clinic_id === values[1] &&
              row.actor_id === values[2] &&
              row.patient_id === values[3] &&
              row.encounter_idempotency_key_hash != null &&
              row.encounter_id == null &&
              row.id !== values[4],
          ) as Row[],
        };
      if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
      if (sql.includes("SELECT id, patient_id, actor_id")) {
        return {
          rows: rows.filter(
            (row) =>
              row.tenant_id === values[0] &&
              row.clinic_id === values[1] &&
              row.encounter_idempotency_key_hash === values[2],
          ) as Row[],
        };
      }
      if (sql.includes("AND issue_key_hash")) {
        const [tenantId, clinicId, issueHash] = values as string[];
        return {
          rows: rows.filter(
            (row) =>
              row.tenant_id === tenantId &&
              row.clinic_id === clinicId &&
              row.issue_key_hash === issueHash,
          ) as Row[],
        };
      }
      if (sql.includes("AND id = $3") && sql.includes("SELECT")) {
        const [tenantId, clinicId, id] = values as string[];
        return {
          rows: rows.filter(
            (row) =>
              row.tenant_id === tenantId &&
              row.clinic_id === clinicId &&
              row.id === id,
          ) as Row[],
        };
      }
      if (sql.includes("DELETE FROM patient_confirmation_receipt")) {
        const [tenantId, clinicId, id] = values as string[];
        const index = rows.findIndex(
          (row) =>
            row.tenant_id === tenantId &&
            row.clinic_id === clinicId &&
            row.id === id,
        );
        if (index >= 0) rows.splice(index, 1);
        return { rows: [] };
      }
      if (sql.includes("INSERT INTO patient_confirmation_receipt")) {
        rows.push({
          id: values[0] as string,
          tenant_id: values[1] as string,
          clinic_id: values[2] as string,
          actor_id: values[3] as string,
          patient_id: values[4] as string,
          issue_key_hash: values[5] as string,
          encounter_idempotency_key_hash: null,
          encounter_id: null,
          appointment_idempotency_key_hash: null,
          appointment_id: null,
          expires_at: values[6] as Date,
        });
        return { rows: [] };
      }
      if (sql.includes("SET encounter_idempotency_key_hash")) {
        const [hash, tenantId, clinicId, id] = values as string[];
        const row = rows.find(
          (item) =>
            item.tenant_id === tenantId &&
            item.clinic_id === clinicId &&
            item.id === id &&
            item.encounter_idempotency_key_hash == null,
        );
        if (row) row.encounter_idempotency_key_hash = hash;
        return { rows: [] };
      }
      if (sql.includes("SET encounter_id")) {
        const [encounterId, tenantId, clinicId, id, actorId, patientId] =
          values as string[];
        const row = rows.find(
          (item) =>
            item.tenant_id === tenantId &&
            item.clinic_id === clinicId &&
            item.id === id &&
            item.actor_id === actorId &&
            item.patient_id === patientId &&
            item.encounter_idempotency_key_hash != null &&
            (item.encounter_id == null || item.encounter_id === encounterId),
        );
        if (!row) return { rows: [] };
        row.encounter_id = encounterId;
        return { rows: [{ id: row.id }] as Row[] };
      }
      if (sql.includes("SET appointment_idempotency_key_hash")) {
        const [hash, tenantId, clinicId, id] = values as string[];
        const row = rows.find(
          (item) =>
            item.tenant_id === tenantId &&
            item.clinic_id === clinicId &&
            item.id === id &&
            item.encounter_idempotency_key_hash == null &&
            item.appointment_idempotency_key_hash == null,
        );
        if (row) row.appointment_idempotency_key_hash = hash;
        return { rows: [] };
      }
      if (sql.includes("SET appointment_id")) {
        const [appointmentId, tenantId, clinicId, id, actorId, patientId] =
          values as string[];
        const row = rows.find(
          (item) =>
            item.tenant_id === tenantId &&
            item.clinic_id === clinicId &&
            item.id === id &&
            item.actor_id === actorId &&
            item.patient_id === patientId &&
            item.appointment_idempotency_key_hash != null &&
            (item.appointment_id == null ||
              item.appointment_id === appointmentId),
        );
        if (!row) return { rows: [] };
        row.appointment_id = appointmentId;
        return { rows: [{ id: row.id }] as Row[] };
      }
      if (sql.includes("AND encounter_id = $4")) {
        const [tenantId, clinicId, patientId, encounterId] = values as string[];
        return {
          rows: rows.filter(
            (row) =>
              row.tenant_id === tenantId &&
              row.clinic_id === clinicId &&
              row.patient_id === patientId &&
              row.encounter_id === encounterId,
          ) as Row[],
        };
      }
      throw new Error(`unsupported fake SQL: ${sql}`);
    },
    async transaction<T>(work: (transaction: SqlExecutor) => Promise<T>) {
      return work(executor);
    },
  };

  return executor;
}

async function issueAudited(
  gate: PostgresPatientConfirmationGate,
  input: PatientConfirmationIssueInput,
) {
  return gate.withAuditTransaction(async (transactionGate, audit) => {
    const receipt = await transactionGate.issue(input);
    await audit.recordConfirmation({
      ...input,
      confirmationId: receipt.id,
      actorRole: "DOCTOR",
      correlationId: "gate-test-confirmation",
    });
    return receipt;
  });
}

const context = { tenantId: "tenant-a", clinicId: "clinic-a" };

function issueInput(overrides: Record<string, unknown> = {}) {
  return {
    context,
    patientId: "patient-1",
    actorId: "doctor-1",
    idempotencyKey: "confirm-request-1",
    confirmationId: "123e4567-e89b-42d3-a456-426614174000",
    ...overrides,
  };
}

describe("PostgresPatientConfirmationGate", () => {
  it("returns the same receipt for the same scoped confirmation request", async () => {
    const gate = new PostgresPatientConfirmationGate(createFakeDatabase());
    const first = await issueAudited(gate, issueInput());
    const replay = await issueAudited(
      gate,
      issueInput({ confirmationId: "123e4567-e89b-42d3-a456-426614174001" }),
    );

    expect(replay).toEqual(first);
    expect(first.patientId).toBe("patient-1");
  });

  it("stores only hashed idempotency keys", async () => {
    const database = createFakeDatabase();
    const gate = new PostgresPatientConfirmationGate(database);
    await issueAudited(gate, issueInput());
    const inserted = await database.query<{ issue_key_hash: string }>(
      "SELECT FROM patient_confirmation_receipt WHERE tenant_id = $1 AND clinic_id = $2 AND issue_key_hash = $3",
      [
        "tenant-a",
        "clinic-a",
        hashKey("tenant-a:clinic-a:doctor-1:patient-1:confirm-request-1"),
      ],
    );

    expect(inserted.rows[0]?.issue_key_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(inserted.rows)).not.toContain("confirm-request-1");
  });

  it("allows an idempotent retry but rejects the same receipt for another encounter request", async () => {
    const gate = new PostgresPatientConfirmationGate(createFakeDatabase());
    const receipt = await issueAudited(gate, issueInput());
    const binding = {
      context,
      patientId: "patient-1",
      actorId: "doctor-1",
      confirmationId: receipt.id,
      encounterIdempotencyKey: "encounter-request-1",
    };

    await expect(gate.bindToEncounter(binding)).resolves.toBeUndefined();
    await expect(gate.bindToEncounter(binding)).resolves.toBeUndefined();
    await expect(
      gate.bindToEncounter({
        ...binding,
        encounterIdempotencyKey: "encounter-request-2",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_ALREADY_BOUND" });
  });

  it("rejects cross-tenant receipt use", async () => {
    const gate = new PostgresPatientConfirmationGate(createFakeDatabase());
    const receipt = await issueAudited(gate, issueInput());

    await expect(
      gate.bindToEncounter({
        context: { tenantId: "tenant-b", clinicId: "clinic-a" },
        patientId: "patient-1",
        actorId: "doctor-1",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_REQUIRED" });
  });

  it("rejects cross-actor receipt use", async () => {
    const gate = new PostgresPatientConfirmationGate(createFakeDatabase());
    const receipt = await issueAudited(gate, issueInput());

    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-1",
        actorId: "doctor-2",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_FORBIDDEN" });
  });

  it("rejects cross-patient receipt use", async () => {
    const gate = new PostgresPatientConfirmationGate(createFakeDatabase());
    const receipt = await issueAudited(gate, issueInput());

    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-2",
        actorId: "doctor-1",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_FORBIDDEN" });
  });

  it("fails closed when a receipt reaches its five-minute expiry", async () => {
    const issuedAt = new Date("2026-09-11T01:00:00.000Z");
    let now = issuedAt;
    const gate = new PostgresPatientConfirmationGate(
      createFakeDatabase(),
      () => now,
    );
    const receipt = await issueAudited(gate, issueInput());
    now = new Date(issuedAt.getTime() + 5 * 60 * 1000);

    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-1",
        actorId: "doctor-1",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_REQUIRED" });
  });

  it("attaches an Encounter id for workspace display without storing demographics", async () => {
    const database = createFakeDatabase();
    const gate = new PostgresPatientConfirmationGate(database);
    const receipt = await issueAudited(gate, issueInput());
    await gate.bindToEncounter({
      context,
      patientId: "patient-1",
      actorId: "doctor-1",
      confirmationId: receipt.id,
      encounterIdempotencyKey: "encounter-request-1",
    });
    await gate.attachBoundEncounter({
      context,
      patientId: "patient-1",
      actorId: "doctor-1",
      confirmationId: receipt.id,
      encounterId: "encounter-1",
    });

    await expect(
      gate.findBoundEncounter({
        context,
        patientId: "patient-1",
        encounterId: "encounter-1",
      }),
    ).resolves.toBe(true);
    await expect(
      gate.findBoundEncounter({
        context,
        patientId: "patient-1",
        encounterId: "encounter-other",
      }),
    ).resolves.toBe(false);
    await expect(
      gate.findBoundEncounter({
        context: { tenantId: "tenant-b", clinicId: "clinic-a" },
        patientId: "patient-1",
        encounterId: "encounter-1",
      }),
    ).resolves.toBe(false);
    expect(
      JSON.stringify(
        await database.query(
          "SELECT FROM patient_confirmation_receipt WHERE tenant_id = $1 AND clinic_id = $2 AND issue_key_hash = $3",
          [
            "tenant-a",
            "clinic-a",
            hashKey("tenant-a:clinic-a:doctor-1:patient-1:confirm-request-1"),
          ],
        ),
      ),
    ).not.toMatch(/张三|138|SOAP/);
  });

  it("hashes and exclusively binds a receipt to one Appointment request", async () => {
    const database = createFakeDatabase();
    const gate = new PostgresPatientConfirmationGate(database);
    const receipt = await issueAudited(gate, issueInput());
    const binding = {
      context,
      patientId: "patient-1",
      actorId: "doctor-1",
      confirmationId: receipt.id,
      appointmentIdempotencyKey: "appointment-request-1",
    };

    await expect(gate.bindToAppointment(binding)).resolves.toBeUndefined();
    await expect(gate.bindToAppointment(binding)).resolves.toBeUndefined();
    await gate.attachBoundAppointment({
      context,
      patientId: "patient-1",
      actorId: "doctor-1",
      confirmationId: receipt.id,
      appointmentId: "appointment-1",
    });
    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-1",
        actorId: "doctor-1",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_ALREADY_BOUND" });
    const stored = await database.query<StoredReceipt>(
      "SELECT FROM patient_confirmation_receipt WHERE tenant_id = $1 AND clinic_id = $2 AND issue_key_hash = $3",
      [
        "tenant-a",
        "clinic-a",
        hashKey("tenant-a:clinic-a:doctor-1:patient-1:confirm-request-1"),
      ],
    );
    expect(stored.rows[0]?.appointment_idempotency_key_hash).toBe(
      hashKey("appointment-request-1"),
    );
    expect(stored.rows[0]?.appointment_id).toBe("appointment-1");
    expect(JSON.stringify(stored.rows)).not.toContain("appointment-request-1");
  });
});
