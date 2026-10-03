import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import {
  CAPTURE_TOTAL_MAX_BYTES,
  captureDeviceState,
  captureStateForAcknowledgement,
  validateCaptureChunk,
  validateCaptureProgress,
  type CaptureCommandAction,
  type CaptureDeviceState,
  type CaptureRunState,
  type CaptureRunView,
} from "../domain/clinical-scribe-capture.js";
import { AppError } from "../errors.js";
import type {
  ArmCaptureDeviceInput,
  BindCaptureRunInput,
  CaptureChunkRecord,
  CaptureHeartbeatInput,
  ClinicalScribeCaptureRepository,
  QueueCaptureCommandInput,
  ReadActiveCaptureRunInput,
  ReadCaptureChunksInput,
  ReadCaptureDeviceInput,
  ReadCaptureRunInput,
  ReleaseStaleEmptyCaptureRunInput,
  UpdateCaptureRunStateInput,
  WriteCaptureChunkInput,
} from "../ports/clinical-scribe-capture-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface DeviceRow {
  id: string;
  state: Exclude<CaptureDeviceState, "OFFLINE">;
  last_heartbeat_at: Date;
}

interface RunRow {
  session_id: string;
  encounter_id: string;
  device_id: string;
  state: CaptureRunState;
  command_action: CaptureCommandAction | null;
  command_version: number;
  acknowledged_command_version: number;
  command_issued_at: Date;
  active_recording_ms: number;
  last_heartbeat_at: Date;
  failure_code: CaptureRunView["failureCode"] | null;
}

interface ChunkRow {
  sequence: number;
  duration_ms: number;
  byte_length: number;
  content_sha256: string;
  ciphertext: Buffer;
  iv: Buffer;
  auth_tag: Buffer;
  encryption_context_version: number;
}

function keyFromHex(keyHex: string): Buffer {
  const key = Buffer.from(keyHex, "hex");
  if (key.length !== 32)
    throw new Error("Clinical scribe capture encryption key must be 32 bytes");
  return key;
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function chunkAad(
  input: {
    context: { tenantId: string; clinicId: string };
    encounterId: string;
    sessionId: string;
    deviceId: string;
    sequence: number;
  },
  version = 1,
): Buffer {
  return Buffer.from(
    [
      "clinical-scribe-capture-chunk",
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
      input.sessionId,
      input.deviceId,
      input.sequence,
      `v${version}`,
    ].join(":"),
    "utf8",
  );
}

function toRun(row: RunRow): CaptureRunView {
  const run: CaptureRunView = {
    sessionId: row.session_id,
    encounterId: row.encounter_id,
    deviceId: row.device_id,
    state: row.state,
    activeRecordingMs: row.active_recording_ms,
    lastHeartbeatAt: row.last_heartbeat_at.toISOString(),
    commandVersion: row.command_version,
    acknowledgedCommandVersion: row.acknowledged_command_version,
    commandIssuedAt: row.command_issued_at.toISOString(),
    ...(row.failure_code ? { failureCode: row.failure_code } : {}),
  };
  if (
    row.command_action &&
    row.command_version > row.acknowledged_command_version
  ) {
    run.command = {
      version: row.command_version,
      action: row.command_action,
      encounterId: row.encounter_id,
      sessionId: row.session_id,
    };
  }
  return run;
}

async function appendAudit(
  database: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    encounterId: string;
    sessionId?: string;
    eventType: string;
    outcome?: "SUCCEEDED" | "FAILED";
    actorId: string;
    actorRole: string;
    correlationId: string;
    idempotencyKeyHash?: string;
    failureCode?: string;
  },
): Promise<void> {
  const referenceHash = hash(
    [
      input.tenantId,
      input.clinicId,
      input.encounterId,
      input.sessionId ?? "",
      input.eventType,
      input.outcome ?? "SUCCEEDED",
      input.actorId,
      input.correlationId,
      input.idempotencyKeyHash ?? "",
      input.failureCode ?? "",
    ].join(":"),
  );
  await database.query(
    `INSERT INTO clinical_scribe_audit_event (
       id, tenant_id, clinic_id, encounter_id, session_id, event_type, outcome,
       actor_id, actor_role, correlation_id, idempotency_key_hash,
       reference_hash, failure_code
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      input.encounterId,
      input.sessionId ?? null,
      input.eventType,
      input.outcome ?? "SUCCEEDED",
      input.actorId,
      input.actorRole,
      input.correlationId,
      input.idempotencyKeyHash ?? null,
      referenceHash,
      input.failureCode ?? null,
    ],
  );
}

const RUN_COLUMNS = `session_id, encounter_id, device_id, state, command_action,
  command_version, acknowledged_command_version, active_recording_ms,
  command_issued_at, last_heartbeat_at, failure_code`;

export class PostgresClinicalScribeCaptureRepository implements ClinicalScribeCaptureRepository {
  private readonly key: Buffer;

  constructor(
    private readonly database: TransactionalSqlExecutor,
    encryptionKeyHex: string,
  ) {
    this.key = keyFromHex(encryptionKeyHex);
  }

  async armDevice(input: ArmCaptureDeviceInput) {
    return this.database.transaction(async (transaction) => {
      const active = await transaction.query<DeviceRow>(
        `SELECT device.id, device.state, device.last_heartbeat_at
           FROM clinical_scribe_capture_device AS device
           JOIN clinical_scribe_capture_run AS run ON run.device_id = device.id
          WHERE device.tenant_id = $1
            AND device.clinic_id = $2 AND device.doctor_id = $3
            AND run.state NOT IN ('DRAFT_READY','FAILED','CONSENT_WITHDRAWN')
          LIMIT 1 FOR UPDATE OF device`,
        [input.context.tenantId, input.context.clinicId, input.actor.id],
      );
      if (active.rows[0]) {
        if (active.rows[0].id !== input.deviceId) {
          throw new AppError(
            409,
            "CAPTURE_SESSION_EXISTS",
            "当前医生已有进行中的采音会话。",
            false,
          );
        }
        const refreshed = await transaction.query<DeviceRow>(
          `UPDATE clinical_scribe_capture_device
              SET last_heartbeat_at = $2::timestamptz,
                  lease_expires_at = $2::timestamptz + INTERVAL '10 seconds',
                  updated_at = $2::timestamptz
            WHERE id = $1 RETURNING id, state, last_heartbeat_at`,
          [input.deviceId, input.occurredAt],
        );
        await appendAudit(transaction, {
          tenantId: input.context.tenantId,
          clinicId: input.context.clinicId,
          encounterId: `capture-device:${input.deviceId}`,
          eventType: "CAPTURE_DEVICE_REARMED",
          actorId: input.actor.id,
          actorRole: input.actor.role,
          correlationId: input.correlationId,
        });
        const row = refreshed.rows[0]!;
        return {
          id: row.id,
          state: row.state,
          lastHeartbeatAt: row.last_heartbeat_at.toISOString(),
        };
      }
      await transaction.query(
        `UPDATE clinical_scribe_capture_device
            SET state = 'REVOKED', updated_at = $4::timestamptz
          WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
            AND id <> $5 AND state <> 'REVOKED'`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.occurredAt,
          input.deviceId,
        ],
      );
      const result = await transaction.query<DeviceRow>(
        `INSERT INTO clinical_scribe_capture_device (
           id, tenant_id, clinic_id, doctor_id, state, last_heartbeat_at,
           lease_expires_at, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,'READY',$5::timestamptz,$5::timestamptz + INTERVAL '10 seconds',$5::timestamptz,$5::timestamptz)
         ON CONFLICT (id) DO UPDATE SET
           state = 'READY', last_heartbeat_at = EXCLUDED.last_heartbeat_at,
           lease_expires_at = EXCLUDED.lease_expires_at,
           updated_at = EXCLUDED.updated_at
         WHERE clinical_scribe_capture_device.tenant_id = EXCLUDED.tenant_id
           AND clinical_scribe_capture_device.clinic_id = EXCLUDED.clinic_id
           AND clinical_scribe_capture_device.doctor_id = EXCLUDED.doctor_id
         RETURNING id, state, last_heartbeat_at`,
        [
          input.deviceId,
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.occurredAt,
        ],
      );
      if (!result.rows[0])
        throw new AppError(
          409,
          "CAPTURE_DEVICE_SCOPE_CONFLICT",
          "采音设备标识已被其他范围使用。",
          false,
        );
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: `capture-device:${input.deviceId}`,
        eventType: "CAPTURE_DEVICE_ARMED",
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
      });
      return {
        id: result.rows[0].id,
        state: result.rows[0].state,
        lastHeartbeatAt: result.rows[0].last_heartbeat_at.toISOString(),
      };
    });
  }

  async readDevice(input: ReadCaptureDeviceInput) {
    const values: unknown[] = [
      input.context.tenantId,
      input.context.clinicId,
      input.actor.id,
    ];
    const deviceFilter = input.deviceId
      ? `AND id = $${values.push(input.deviceId)}`
      : "";
    const result = await this.database.query<DeviceRow>(
      `SELECT id, state, last_heartbeat_at FROM clinical_scribe_capture_device
        WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
          AND state <> 'REVOKED' ${deviceFilter}
        ORDER BY updated_at DESC LIMIT 1`,
      values,
    );
    const row = result.rows[0];
    if (!row) return undefined;
    return {
      id: row.id,
      state: captureDeviceState(
        row.state,
        row.last_heartbeat_at.toISOString(),
        new Date(input.occurredAt),
      ),
      lastHeartbeatAt: row.last_heartbeat_at.toISOString(),
    };
  }

  async readActiveRun(
    input: ReadActiveCaptureRunInput,
  ): Promise<CaptureRunView | undefined> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<RunRow>(
        `SELECT ${RUN_COLUMNS} FROM clinical_scribe_capture_run
          WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
            AND state NOT IN ('DRAFT_READY','FAILED','CONSENT_WITHDRAWN')
          ORDER BY updated_at DESC LIMIT 1`,
        [input.context.tenantId, input.context.clinicId, input.actor.id],
      );
      const row = result.rows[0];
      if (!row) return undefined;
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: row.encounter_id,
        sessionId: row.session_id,
        eventType: "CAPTURE_ACTIVE_RUN_VIEWED",
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
      });
      return toRun(row);
    });
  }

  async releaseStaleEmptyRun(
    input: ReleaseStaleEmptyCaptureRunInput,
  ): Promise<CaptureRunView> {
    return this.database.transaction(async (transaction) => {
      const locked = await transaction.query<{
        session_id: string;
        last_heartbeat_at: Date;
      }>(
        `SELECT run.session_id, run.last_heartbeat_at
           FROM clinical_scribe_capture_run AS run
           JOIN clinical_scribe_session AS session ON session.id = run.session_id
          WHERE run.tenant_id = $1 AND run.clinic_id = $2
            AND run.doctor_id = $3 AND run.session_id = $4
            AND run.state = 'UPLOADING' AND session.status = 'STOPPED'
          FOR UPDATE OF run`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.sessionId,
        ],
      );
      const row = locked.rows[0];
      if (
        !row ||
        Date.parse(input.occurredAt) - row.last_heartbeat_at.getTime() < 60_000
      ) {
        throw new AppError(
          409,
          "CAPTURE_RECOVERY_NOT_READY",
          "上一段录音仍可能在上传，请稍后重试或返回原就诊处理。",
          false,
        );
      }
      const chunks = await transaction.query<{ present: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM clinical_scribe_audio_chunk
            WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
              AND session_id = $4
         ) AS present`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.sessionId,
        ],
      );
      if (chunks.rows[0]?.present) {
        throw new AppError(
          409,
          "CAPTURE_RECOVERY_HAS_AUDIO",
          "上一段录音仍有加密分片，不能作为空录音释放；请返回原就诊核对。",
          false,
        );
      }
      const updated = await transaction.query<RunRow>(
        `UPDATE clinical_scribe_capture_run
            SET state = 'FAILED', failure_code = 'CAPTURE_AUDIO_INCOMPLETE',
                updated_at = $5::timestamptz
          WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
            AND session_id = $4 RETURNING ${RUN_COLUMNS}`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.sessionId,
          input.occurredAt,
        ],
      );
      await transaction.query(
        `UPDATE clinical_scribe_capture_device
            SET state = 'READY', updated_at = $2::timestamptz
          WHERE id = $1 AND state = 'BUSY'`,
        [updated.rows[0]!.device_id, input.occurredAt],
      );
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: updated.rows[0]!.encounter_id,
        sessionId: input.sessionId,
        eventType: "CAPTURE_FAILED",
        outcome: "FAILED",
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
        failureCode: "CAPTURE_AUDIO_INCOMPLETE",
      });
      return toRun(updated.rows[0]!);
    });
  }

  async bindRun(input: BindCaptureRunInput): Promise<CaptureRunView> {
    return this.database.transaction(async (transaction) => {
      const replay = await transaction.query<RunRow>(
        `SELECT ${RUN_COLUMNS} FROM clinical_scribe_capture_run
          WHERE session_id = $1 AND tenant_id = $2 AND clinic_id = $3
            AND doctor_id = $4 AND encounter_id = $5 AND device_id = $6`,
        [
          input.sessionId,
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.encounterId,
          input.deviceId,
        ],
      );
      if (replay.rows[0]) return toRun(replay.rows[0]);
      const device = await transaction.query<DeviceRow>(
        `SELECT id, state, last_heartbeat_at FROM clinical_scribe_capture_device
          WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3 AND doctor_id = $4
            AND state = 'READY' AND lease_expires_at > $5::timestamptz
          FOR UPDATE`,
        [
          input.deviceId,
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.occurredAt,
        ],
      );
      if (!device.rows[0])
        throw new AppError(
          409,
          "CAPTURE_DEVICE_OFFLINE",
          "采音设备未就绪。",
          false,
        );
      let inserted;
      try {
        inserted = await transaction.query<RunRow>(
          `INSERT INTO clinical_scribe_capture_run (
             session_id, tenant_id, clinic_id, doctor_id, encounter_id,
             device_id, state, command_action, command_version,
             acknowledged_command_version, command_issued_at, active_recording_ms,
             last_heartbeat_at, created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,'STARTING','START',1,0,$7::timestamptz,0,$7::timestamptz,$7::timestamptz,$7::timestamptz)
           ON CONFLICT (session_id) DO UPDATE SET updated_at = clinical_scribe_capture_run.updated_at
           RETURNING ${RUN_COLUMNS}`,
          [
            input.sessionId,
            input.context.tenantId,
            input.context.clinicId,
            input.actor.id,
            input.encounterId,
            input.deviceId,
            input.occurredAt,
          ],
        );
      } catch (error) {
        if (
          typeof error === "object" &&
          error &&
          "code" in error &&
          error.code === "23505"
        ) {
          throw new AppError(
            409,
            "CAPTURE_SESSION_EXISTS",
            "当前医生已有进行中的采音会话。",
            false,
          );
        }
        throw error;
      }
      await transaction.query(
        `UPDATE clinical_scribe_capture_device SET state = 'BUSY', updated_at = $2::timestamptz WHERE id = $1`,
        [input.deviceId, input.occurredAt],
      );
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        eventType: "CAPTURE_START_REQUESTED",
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
      });
      if (!inserted.rows[0])
        throw new Error("Capture run insert returned no row");
      return toRun(inserted.rows[0]);
    });
  }

  async readRun(
    input: ReadCaptureRunInput,
  ): Promise<CaptureRunView | undefined> {
    const result = await this.database.query<RunRow>(
      `SELECT ${RUN_COLUMNS} FROM clinical_scribe_capture_run
        WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
          AND encounter_id = $4 AND session_id = $5`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.actor.id,
        input.encounterId,
        input.sessionId,
      ],
    );
    return result.rows[0] ? toRun(result.rows[0]) : undefined;
  }

  async queueCommand(input: QueueCaptureCommandInput) {
    return this.database.transaction(async (transaction) => {
      const keyHash = hash(
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.sessionId,
          input.idempotencyKey,
        ].join(":"),
      );
      const receipt = await transaction.query<{ event_type: string }>(
        `SELECT event_type FROM clinical_scribe_audit_event
          WHERE tenant_id = $1 AND clinic_id = $2 AND session_id = $3
            AND idempotency_key_hash = $4
            AND event_type LIKE 'CAPTURE_%_REQUESTED'
          LIMIT 1`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.sessionId,
          keyHash,
        ],
      );
      const current = await transaction.query<
        RunRow & { command_idempotency_key_hash: string | null }
      >(
        `SELECT ${RUN_COLUMNS}, command_idempotency_key_hash FROM clinical_scribe_capture_run
          WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
            AND encounter_id = $4 AND session_id = $5 FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.encounterId,
          input.sessionId,
        ],
      );
      const row = current.rows[0];
      if (!row)
        throw new AppError(
          404,
          "CAPTURE_RUN_NOT_FOUND",
          "未找到采音会话。",
          false,
        );
      if (receipt.rows[0]) {
        if (
          receipt.rows[0].event_type !== `CAPTURE_${input.action}_REQUESTED`
        ) {
          throw new AppError(
            409,
            "CAPTURE_IDEMPOTENCY_CONFLICT",
            "同一幂等键不能用于不同采音命令。",
            false,
          );
        }
        return { run: toRun(row), replayed: true };
      }
      const updated = await transaction.query<RunRow>(
        `UPDATE clinical_scribe_capture_run SET command_action = $6,
           command_version = command_version + 1,
           command_idempotency_key_hash = $7,
           command_issued_at = $8::timestamptz, failure_code = NULL,
           updated_at = $8::timestamptz
         WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
           AND encounter_id = $4 AND session_id = $5 RETURNING ${RUN_COLUMNS}`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.encounterId,
          input.sessionId,
          input.action,
          keyHash,
          input.occurredAt,
        ],
      );
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        eventType: `CAPTURE_${input.action}_REQUESTED`,
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
        idempotencyKeyHash: keyHash,
      });
      return { run: toRun(updated.rows[0]!), replayed: false };
    });
  }

  async heartbeat(input: CaptureHeartbeatInput) {
    return this.database.transaction(async (transaction) => {
      const deviceResult = await transaction.query<DeviceRow>(
        `UPDATE clinical_scribe_capture_device SET last_heartbeat_at = $5::timestamptz,
           lease_expires_at = $5::timestamptz + INTERVAL '10 seconds', updated_at = $5::timestamptz
         WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3 AND doctor_id = $4
           AND state <> 'REVOKED' RETURNING id, state, last_heartbeat_at`,
        [
          input.deviceId,
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.occurredAt,
        ],
      );
      const device = deviceResult.rows[0];
      if (!device)
        throw new AppError(
          409,
          "CAPTURE_DEVICE_REVOKED",
          "采音设备已失效，请重新启用。",
          false,
        );
      const runResult = await transaction.query<RunRow>(
        `SELECT ${RUN_COLUMNS} FROM clinical_scribe_capture_run
          WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
            AND device_id = $4 AND state NOT IN ('DRAFT_READY','FAILED','CONSENT_WITHDRAWN')
          ORDER BY updated_at DESC LIMIT 1 FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.deviceId,
        ],
      );
      let run = runResult.rows[0];
      if (
        run &&
        input.acknowledgement &&
        input.acknowledgement.commandVersion >= run.acknowledged_command_version
      ) {
        if (
          input.acknowledgement.commandVersion !== run.command_version ||
          !run.command_action
        )
          throw new AppError(
            409,
            "CAPTURE_COMMAND_VERSION_CONFLICT",
            "采音命令版本已更新。",
            false,
          );
        validateCaptureProgress({
          previousActiveMs: run.active_recording_ms,
          nextActiveMs: input.acknowledgement.activeRecordingMs,
        });
        const nextState =
          input.acknowledgement.commandVersion >
          run.acknowledged_command_version
            ? captureStateForAcknowledgement(
                run.command_action,
                input.acknowledgement.state,
              )
            : ["INTERRUPTED", "FAILED"].includes(input.acknowledgement.state)
              ? input.acknowledgement.state
              : run.state;
        const updated = await transaction.query<RunRow>(
          `UPDATE clinical_scribe_capture_run SET state = $2,
             acknowledged_command_version = $3, active_recording_ms = $4,
             last_heartbeat_at = $5::timestamptz, updated_at = $5::timestamptz
           WHERE session_id = $1 RETURNING ${RUN_COLUMNS}`,
          [
            run.session_id,
            nextState,
            run.command_version,
            input.acknowledgement.activeRecordingMs,
            input.occurredAt,
          ],
        );
        run = updated.rows[0];
        if (nextState === "INTERRUPTED")
          await appendAudit(transaction, {
            tenantId: input.context.tenantId,
            clinicId: input.context.clinicId,
            encounterId: run!.encounter_id,
            sessionId: run!.session_id,
            eventType: "CAPTURE_INTERRUPTED",
            actorId: input.actor.id,
            actorRole: input.actor.role,
            correlationId: input.correlationId,
            failureCode: "CAPTURE_DEVICE_OFFLINE",
          });
        if (nextState === "CONSENT_WITHDRAWN") {
          await transaction.query(
            `UPDATE clinical_scribe_capture_device SET state = 'READY',
               updated_at = $2::timestamptz WHERE id = $1 AND state = 'BUSY'`,
            [input.deviceId, input.occurredAt],
          );
        }
      } else if (run) {
        const updated = await transaction.query<RunRow>(
          `UPDATE clinical_scribe_capture_run SET last_heartbeat_at = $2::timestamptz, updated_at = $2::timestamptz WHERE session_id = $1 RETURNING ${RUN_COLUMNS}`,
          [run.session_id, input.occurredAt],
        );
        run = updated.rows[0];
      }
      return {
        device: {
          id: device.id,
          state: device.state,
          lastHeartbeatAt: device.last_heartbeat_at.toISOString(),
        },
        ...(run ? { run: toRun(run) } : {}),
      };
    });
  }

  async writeChunk(input: WriteCaptureChunkInput) {
    validateCaptureChunk(input);
    return this.database.transaction(async (transaction) => {
      const run = await transaction.query<{ id: string }>(
        `SELECT session_id AS id FROM clinical_scribe_capture_run
          WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
            AND encounter_id = $4 AND session_id = $5 AND device_id = $6
            AND state IN ('RECORDING','PAUSED','UPLOADING') FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.encounterId,
          input.sessionId,
          input.deviceId,
        ],
      );
      if (!run.rows[0])
        throw new AppError(
          409,
          "CAPTURE_CHUNK_NOT_ALLOWED",
          "当前采音状态不允许上传分片。",
          false,
        );
      const replay = await transaction.query<{ content_sha256: string }>(
        `SELECT content_sha256 FROM clinical_scribe_audio_chunk
          WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
            AND session_id = $4 AND sequence = $5`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.sessionId,
          input.manifest.sequence,
        ],
      );
      if (replay.rows[0]) {
        if (replay.rows[0].content_sha256 !== input.manifest.contentSha256)
          throw new AppError(
            409,
            "CAPTURE_CHUNK_CONFLICT",
            "录音分片内容冲突。",
            false,
          );
        return { replayed: true };
      }
      const total = await transaction.query<{ byte_length: string }>(
        `SELECT COALESCE(SUM(byte_length),0)::text AS byte_length FROM clinical_scribe_audio_chunk
          WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3 AND session_id = $4`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.sessionId,
        ],
      );
      if (
        Number(total.rows[0]?.byte_length ?? 0) + input.bytes.byteLength >
        CAPTURE_TOTAL_MAX_BYTES
      )
        throw new AppError(
          413,
          "CAPTURE_LIMIT_REACHED",
          "录音已达到总量上限。",
          false,
        );
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", this.key, iv);
      cipher.setAAD(chunkAad({ ...input, sequence: input.manifest.sequence }));
      const ciphertext = Buffer.concat([
        cipher.update(input.bytes),
        cipher.final(),
      ]);
      const authTag = cipher.getAuthTag();
      await transaction.query(
        `INSERT INTO clinical_scribe_audio_chunk (
           id, tenant_id, clinic_id, doctor_id, encounter_id, session_id,
           device_id, sequence, duration_ms, byte_length, content_sha256,
           ciphertext, iv, auth_tag, encryption_context_version
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,1)`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.encounterId,
          input.sessionId,
          input.deviceId,
          input.manifest.sequence,
          input.manifest.durationMs,
          input.bytes.byteLength,
          input.manifest.contentSha256,
          ciphertext,
          iv,
          authTag,
        ],
      );
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        eventType: "CAPTURE_AUDIO_CHUNK_STORED",
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
      });
      return { replayed: false };
    });
  }

  async readChunks(
    input: ReadCaptureChunksInput,
  ): Promise<CaptureChunkRecord[]> {
    const result = await this.database.query<ChunkRow>(
      `SELECT sequence, duration_ms, byte_length, content_sha256, ciphertext,
         iv, auth_tag, encryption_context_version
       FROM clinical_scribe_audio_chunk
       WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
         AND encounter_id = $4 AND session_id = $5 AND device_id = $6
       ORDER BY sequence`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.actor.id,
        input.encounterId,
        input.sessionId,
        input.deviceId,
      ],
    );
    return result.rows.map((row) => {
      const decipher = createDecipheriv("aes-256-gcm", this.key, row.iv);
      decipher.setAAD(
        chunkAad(
          { ...input, sequence: row.sequence },
          row.encryption_context_version,
        ),
      );
      decipher.setAuthTag(row.auth_tag);
      const bytes = Buffer.concat([
        decipher.update(row.ciphertext),
        decipher.final(),
      ]);
      return {
        manifest: {
          sequence: row.sequence,
          durationMs: row.duration_ms,
          byteLength: row.byte_length,
          contentSha256: row.content_sha256,
        },
        bytes: new Uint8Array(bytes),
      };
    });
  }

  async deleteChunks(input: ReadCaptureChunksInput): Promise<void> {
    await this.database.query(
      `DELETE FROM clinical_scribe_audio_chunk
        WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
          AND encounter_id = $4 AND session_id = $5 AND device_id = $6`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.actor.id,
        input.encounterId,
        input.sessionId,
        input.deviceId,
      ],
    );
  }

  async updateRunState(
    input: UpdateCaptureRunStateInput,
  ): Promise<CaptureRunView> {
    return this.database.transaction(async (transaction) => {
      const updated = await transaction.query<RunRow>(
        `UPDATE clinical_scribe_capture_run SET state = $6, failure_code = $7,
           updated_at = $8::timestamptz
         WHERE tenant_id = $1 AND clinic_id = $2 AND doctor_id = $3
           AND encounter_id = $4 AND session_id = $5 RETURNING ${RUN_COLUMNS}`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actor.id,
          input.encounterId,
          input.sessionId,
          input.state,
          input.failureCode ?? null,
          input.occurredAt,
        ],
      );
      if (!updated.rows[0])
        throw new AppError(
          404,
          "CAPTURE_RUN_NOT_FOUND",
          "未找到采音会话。",
          false,
        );
      if (
        ["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN"].includes(input.state)
      ) {
        await transaction.query(
          `UPDATE clinical_scribe_capture_device SET state = 'READY', updated_at = $2::timestamptz WHERE id = $1 AND state = 'BUSY'`,
          [updated.rows[0].device_id, input.occurredAt],
        );
      }
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        eventType: input.auditEvent,
        outcome: input.state === "FAILED" ? "FAILED" : "SUCCEEDED",
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
        ...(input.failureCode ? { failureCode: input.failureCode } : {}),
      });
      return toRun(updated.rows[0]);
    });
  }
}
