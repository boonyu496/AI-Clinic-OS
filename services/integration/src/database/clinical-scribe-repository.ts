import { createHash, randomUUID } from "node:crypto";
import {
  nextRecordingStatus,
  type ClinicalScribeSession,
  type RecordingSessionStatus,
  type RecordingStorageState,
  type RecordingTransitionAction,
} from "../domain/clinical-scribe.js";
import { AppError } from "../errors.js";
import type {
  ClaimExpiredClinicalScribeSessionsInput,
  ClinicalScribeRepository,
  ClinicalScribeStartLookupInput,
  CreateClinicalScribeSessionInput,
  ReadClinicalScribeSessionInput,
  ReadNamedClinicalScribeSessionInput,
  TransitionClinicalScribeSessionInput,
  UpdateClinicalScribeStorageStateInput,
} from "../ports/clinical-scribe-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface ClinicalScribeSessionRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  encounter_id: string;
  patient_id: string;
  actor_id: string;
  actor_role: "DOCTOR";
  status: RecordingSessionStatus;
  storage_state: RecordingStorageState;
  storage_object_ref: string;
  consent_material_version: string;
  consent_material_hash: string;
  consent_subject: "PATIENT" | "LEGAL_REPRESENTATIVE";
  consent_method: "VERBAL" | "WRITTEN";
  consent_confirmed_at: Date;
  version: number;
  started_at: Date;
  updated_at: Date;
  stopped_at: Date | null;
  consent_withdrawn_at: Date | null;
  expires_at: Date;
  prior_storage_state?: RecordingStorageState;
}

const RETURNING_COLUMNS = `
  id, tenant_id, clinic_id, encounter_id, patient_id, actor_id, actor_role,
  status, storage_state, storage_object_ref, consent_material_version,
  consent_material_hash, consent_subject, consent_method, consent_confirmed_at,
  version, started_at, updated_at, stopped_at, consent_withdrawn_at, expires_at`;

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function idempotencyHash(
  input: ClinicalScribeStartLookupInput,
  action: string,
): string {
  return hash(
    [
      "clinical-scribe",
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
      action,
      input.idempotencyKey,
    ].join(":"),
  );
}

function toSession(row: ClinicalScribeSessionRow): ClinicalScribeSession {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    actorId: row.actor_id,
    actorRole: row.actor_role,
    status: row.status,
    storageState: row.storage_state,
    storageObjectRef: row.storage_object_ref,
    consent: {
      materialVersion: row.consent_material_version,
      materialContentSha256: row.consent_material_hash,
      subject: row.consent_subject,
      method: row.consent_method,
      confirmedAt: row.consent_confirmed_at.toISOString(),
      explicitlyConfirmed: true,
    },
    version: row.version,
    startedAt: row.started_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    ...(row.stopped_at ? { stoppedAt: row.stopped_at.toISOString() } : {}),
    ...(row.consent_withdrawn_at
      ? { consentWithdrawnAt: row.consent_withdrawn_at.toISOString() }
      : {}),
    expiresAt: row.expires_at.toISOString(),
  };
}

function transitionEvent(action: RecordingTransitionAction): string {
  return {
    PAUSE: "SESSION_PAUSED",
    RESUME: "SESSION_RESUMED",
    STOP: "SESSION_STOPPED",
    WITHDRAW_CONSENT: "CONSENT_WITHDRAWN",
  }[action];
}

function auditReferenceHash(input: {
  tenantId: string;
  clinicId: string;
  encounterId: string;
  sessionId: string;
  eventType: string;
  outcome: string;
  actorId: string;
  correlationId: string;
  idempotencyKeyHash?: string;
  failureCode?: string;
}): string {
  return hash(
    [
      input.tenantId,
      input.clinicId,
      input.encounterId,
      input.sessionId,
      input.eventType,
      input.outcome,
      input.actorId,
      input.correlationId,
      input.idempotencyKeyHash ?? "",
      input.failureCode ?? "",
    ].join(":"),
  );
}

async function appendAudit(
  database: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    encounterId: string;
    sessionId: string;
    eventType: string;
    outcome: "SUCCEEDED" | "FAILED";
    actorId: string;
    actorRole: string;
    correlationId: string;
    idempotencyKeyHash?: string;
    failureCode?: string;
    occurredAt?: string;
  },
): Promise<void> {
  await database.query(
    `INSERT INTO clinical_scribe_audit_event (
      id, tenant_id, clinic_id, encounter_id, session_id, event_type, outcome,
      actor_id, actor_role, correlation_id, idempotency_key_hash,
      reference_hash, failure_code, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, COALESCE($14, CURRENT_TIMESTAMP))`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      input.encounterId,
      input.sessionId,
      input.eventType,
      input.outcome,
      input.actorId,
      input.actorRole,
      input.correlationId,
      input.idempotencyKeyHash ?? null,
      auditReferenceHash(input),
      input.failureCode ?? null,
      input.occurredAt ?? null,
    ],
  );
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}

async function findSession(
  database: SqlExecutor,
  input: {
    context: { tenantId: string; clinicId: string };
    encounterId: string;
  },
  options: {
    sessionId?: string;
    forUpdate?: boolean;
    openOnly?: boolean;
  } = {},
): Promise<ClinicalScribeSessionRow | undefined> {
  const values: unknown[] = [
    input.context.tenantId,
    input.context.clinicId,
    input.encounterId,
  ];
  const filters: string[] = [];
  if (options.sessionId) {
    filters.push(`AND id = $${values.push(options.sessionId)}`);
  }
  if (options.openOnly) {
    filters.push(`AND status IN ('RECORDING', 'PAUSED')`);
  }
  const ordering = options.sessionId
    ? ""
    : `ORDER BY
        CASE
          WHEN status IN ('RECORDING', 'PAUSED') THEN 0
          ELSE 1
        END,
        started_at DESC
      LIMIT 1`;
  const result = await database.query<ClinicalScribeSessionRow>(
    `SELECT ${RETURNING_COLUMNS}
       FROM clinical_scribe_session
      WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
        ${filters.join(" ")}
      ${ordering}
      ${options.forUpdate ? "FOR UPDATE" : ""}`,
    values,
  );
  return result.rows[0];
}

export class PostgresClinicalScribeRepository implements ClinicalScribeRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async findStartReplay(
    input: ClinicalScribeStartLookupInput,
  ): Promise<ClinicalScribeSession | undefined> {
    const result = await this.database.query<ClinicalScribeSessionRow>(
      `SELECT ${RETURNING_COLUMNS}
         FROM clinical_scribe_session
        WHERE tenant_id = $1 AND clinic_id = $2
          AND start_idempotency_key_hash = $3`,
      [
        input.context.tenantId,
        input.context.clinicId,
        idempotencyHash(input, "START"),
      ],
    );
    return result.rows[0] ? toSession(result.rows[0]) : undefined;
  }

  async createSession(
    input: CreateClinicalScribeSessionInput,
  ): Promise<{ session: ClinicalScribeSession; replayed: boolean }> {
    return this.database.transaction(async (transaction) => {
      const startHash = idempotencyHash(input, "START");
      const replay = await transaction.query<ClinicalScribeSessionRow>(
        `SELECT ${RETURNING_COLUMNS}
           FROM clinical_scribe_session
          WHERE tenant_id = $1 AND clinic_id = $2
            AND start_idempotency_key_hash = $3
          FOR UPDATE`,
        [input.context.tenantId, input.context.clinicId, startHash],
      );
      if (replay.rows[0]) {
        return { session: toSession(replay.rows[0]), replayed: true };
      }
      const existing = await findSession(transaction, input, {
        forUpdate: true,
        openOnly: true,
      });
      if (existing) {
        throw new AppError(
          409,
          "CLINICAL_SCRIBE_SESSION_EXISTS",
          "当前就诊已有进行中的录音，请先停止后再开始新的录音。",
          false,
        );
      }
      let inserted;
      try {
        inserted = await transaction.query<ClinicalScribeSessionRow>(
          `INSERT INTO clinical_scribe_session (
          id, tenant_id, clinic_id, encounter_id, patient_id, actor_id,
          actor_role, status, storage_state, storage_object_ref,
          consent_material_version, consent_material_hash, consent_subject,
          consent_method, consent_confirmed_at, start_idempotency_key_hash,
          version, started_at, updated_at, expires_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, 'DOCTOR', 'RECORDING', 'READY', $7,
          $8, $9, $10, $11, $12, $13, 1, $14, $14, $15
        ) RETURNING ${RETURNING_COLUMNS}`,
          [
            input.sessionId,
            input.context.tenantId,
            input.context.clinicId,
            input.encounterId,
            input.patientId,
            input.actor.id,
            input.storageObjectRef,
            input.consent.materialVersion,
            input.consent.materialContentSha256,
            input.consent.subject,
            input.consent.method,
            input.consent.confirmedAt,
            startHash,
            input.startedAt,
            input.expiresAt,
          ],
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AppError(
            409,
            "CLINICAL_SCRIBE_SESSION_EXISTS",
            "当前就诊已有进行中的录音，请先停止后再开始新的录音。",
            false,
          );
        }
        throw error;
      }
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        eventType: "SESSION_STARTED",
        outcome: "SUCCEEDED",
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
        idempotencyKeyHash: startHash,
        occurredAt: input.startedAt,
      });
      if (!inserted.rows[0]) throw new Error("Session insert returned no row");
      return { session: toSession(inserted.rows[0]), replayed: false };
    });
  }

  async readSessionHistory(
    input: ReadClinicalScribeSessionInput,
  ): Promise<ClinicalScribeSession[]> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<ClinicalScribeSessionRow>(
        `SELECT ${RETURNING_COLUMNS} FROM clinical_scribe_session WHERE tenant_id=$1 AND clinic_id=$2 AND encounter_id=$3 ORDER BY started_at DESC, id DESC LIMIT 100`,
        [input.context.tenantId, input.context.clinicId, input.encounterId],
      );
      for (const row of result.rows)
        await appendAudit(transaction, {
          tenantId: input.context.tenantId,
          clinicId: input.context.clinicId,
          encounterId: input.encounterId,
          sessionId: row.id,
          eventType: "SESSION_VIEWED",
          outcome: "SUCCEEDED",
          actorId: input.actor.id,
          actorRole: input.actor.role,
          correlationId: input.correlationId,
        });
      return result.rows.reverse().map(toSession);
    });
  }

  async readCurrentSession(
    input: ReadClinicalScribeSessionInput,
  ): Promise<ClinicalScribeSession | undefined> {
    return this.database.transaction(async (transaction) => {
      const row = await findSession(transaction, input);
      if (!row) return undefined;
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: row.id,
        eventType: "SESSION_VIEWED",
        outcome: "SUCCEEDED",
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
      });
      return toSession(row);
    });
  }

  async findScopedSession(
    input: ReadNamedClinicalScribeSessionInput,
  ): Promise<ClinicalScribeSession | undefined> {
    const row = await findSession(this.database, input, {
      sessionId: input.sessionId,
    });
    return row ? toSession(row) : undefined;
  }

  async transitionSession(
    input: TransitionClinicalScribeSessionInput,
  ): Promise<{ session: ClinicalScribeSession; replayed: boolean }> {
    return this.database.transaction(async (transaction) => {
      const eventType = transitionEvent(input.action);
      const operationHash = idempotencyHash(input, input.action);
      const receipt = await transaction.query<{ id: string }>(
        `SELECT id FROM clinical_scribe_audit_event
          WHERE tenant_id = $1 AND clinic_id = $2 AND session_id = $3
            AND event_type = $4 AND idempotency_key_hash = $5`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.sessionId,
          eventType,
          operationHash,
        ],
      );
      if (receipt.rows[0]) {
        const replay = await findSession(transaction, input, {
          sessionId: input.sessionId,
        });
        if (!replay) {
          throw new AppError(
            404,
            "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
            "未找到当前录音会话。",
            false,
          );
        }
        return { session: toSession(replay), replayed: true };
      }
      const current = await findSession(transaction, input, {
        sessionId: input.sessionId,
        forUpdate: true,
      });
      if (!current) {
        throw new AppError(
          404,
          "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
          "未找到当前录音会话。",
          false,
        );
      }
      if (current.version !== input.expectedVersion) {
        throw new AppError(
          409,
          "CLINICAL_SCRIBE_VERSION_CONFLICT",
          "录音会话状态已更新，请刷新后重试。",
          false,
        );
      }
      const status = nextRecordingStatus(current.status, input.action);
      const storageState =
        status === "CONSENT_WITHDRAWN"
          ? "DELETION_PENDING"
          : current.storage_state;
      const updated = await transaction.query<ClinicalScribeSessionRow>(
        `UPDATE clinical_scribe_session
            SET status = $5::varchar, storage_state = $6::varchar,
                version = version + 1,
                updated_at = $7::timestamptz,
                stopped_at = CASE
                  WHEN $5::varchar = 'STOPPED' THEN $7::timestamptz
                  ELSE stopped_at
                END,
                consent_withdrawn_at = CASE
                  WHEN $5::varchar = 'CONSENT_WITHDRAWN' THEN $7::timestamptz
                  ELSE consent_withdrawn_at
                END
          WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
            AND id = $4 AND version = $8
          RETURNING ${RETURNING_COLUMNS}`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.sessionId,
          status,
          storageState,
          input.occurredAt,
          input.expectedVersion,
        ],
      );
      if (!updated.rows[0]) {
        throw new AppError(
          409,
          "CLINICAL_SCRIBE_VERSION_CONFLICT",
          "录音会话状态已更新，请刷新后重试。",
          false,
        );
      }
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        eventType,
        outcome: "SUCCEEDED",
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
        idempotencyKeyHash: operationHash,
        occurredAt: input.occurredAt,
      });
      return { session: toSession(updated.rows[0]), replayed: false };
    });
  }

  async updateStorageState(
    input: UpdateClinicalScribeStorageStateInput,
  ): Promise<ClinicalScribeSession> {
    return this.database.transaction(async (transaction) => {
      const current = await findSession(transaction, input, {
        sessionId: input.sessionId,
        forUpdate: true,
      });
      if (!current) {
        throw new AppError(
          404,
          "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
          "未找到当前录音会话。",
          false,
        );
      }
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        eventType:
          input.state === "DELETED"
            ? "STORAGE_DELETED"
            : "STORAGE_DELETE_FAILED",
        outcome: input.state === "DELETED" ? "SUCCEEDED" : "FAILED",
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
        ...(input.failureCode ? { failureCode: input.failureCode } : {}),
        occurredAt: input.occurredAt,
      });
      const updated = await transaction.query<ClinicalScribeSessionRow>(
        `UPDATE clinical_scribe_session
            SET storage_state = $5::varchar,
                deletion_claimed_at = NULL,
                deletion_retry_after = CASE
                  WHEN $5::varchar = 'DELETION_PENDING'
                    THEN $6::timestamptz + INTERVAL '5 minutes'
                  ELSE NULL
                END,
                updated_at = $6::timestamptz
          WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
            AND id = $4
          RETURNING ${RETURNING_COLUMNS}`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.sessionId,
          input.state,
          input.occurredAt,
        ],
      );
      if (!updated.rows[0])
        throw new Error("Storage state update returned no row");
      return toSession(updated.rows[0]);
    });
  }

  async claimExpiredSessions(
    input: ClaimExpiredClinicalScribeSessionsInput,
  ): Promise<ClinicalScribeSession[]> {
    return this.database.transaction(async (transaction) => {
      const claimed = await transaction.query<ClinicalScribeSessionRow>(
        `WITH due AS (
           SELECT id AS claimed_id, storage_state AS prior_storage_state
             FROM clinical_scribe_session
            WHERE (
              storage_state = 'READY' AND expires_at <= $1::timestamptz
            ) OR (
              storage_state = 'DELETION_PENDING'
              AND (
                deletion_retry_after IS NULL
                OR deletion_retry_after <= $1::timestamptz
              )
            )
            ORDER BY expires_at, id
            LIMIT $2
            FOR UPDATE SKIP LOCKED
         )
         UPDATE clinical_scribe_session AS session
            SET status = CASE
                  WHEN session.status = 'CONSENT_WITHDRAWN' THEN session.status
                  ELSE 'STOPPED'
                END,
                storage_state = 'DELETION_PENDING',
                deletion_claimed_at = $1::timestamptz,
                deletion_retry_after = $1::timestamptz + INTERVAL '5 minutes',
                version = version + 1,
                updated_at = $1::timestamptz,
                stopped_at = COALESCE(stopped_at, $1::timestamptz)
           FROM due
          WHERE session.id = due.claimed_id
          RETURNING ${RETURNING_COLUMNS}, due.prior_storage_state`,
        [input.occurredAt, input.limit],
      );
      for (const row of claimed.rows) {
        await appendAudit(transaction, {
          tenantId: row.tenant_id,
          clinicId: row.clinic_id,
          encounterId: row.encounter_id,
          sessionId: row.id,
          eventType:
            row.prior_storage_state === "READY"
              ? "SESSION_EXPIRED"
              : "STORAGE_DELETE_RETRY_CLAIMED",
          outcome: "SUCCEEDED",
          actorId: input.actor.id,
          actorRole: input.actor.role,
          correlationId: input.correlationId,
          occurredAt: input.occurredAt,
        });
      }
      return claimed.rows.map(toSession);
    });
  }
}
