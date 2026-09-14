import {
  createHash,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { AppError } from "../errors.js";
import type {
  ClinicalScribeAudioObjectInput,
  ClinicalScribeAudioStorage,
  CreateClinicalScribeStorageInput,
  DeleteClinicalScribeStorageInput,
  WriteClinicalScribeAudioInput,
} from "../ports/clinical-scribe-audio-storage.js";
import type { TransactionalSqlExecutor } from "./encounter-note-repository.js";

interface AudioRow {
  ciphertext: Buffer;
  iv: Buffer;
  auth_tag: Buffer;
  content_type: string | null;
  file_name: string | null;
  encryption_context_version: number;
}

interface SessionRow {
  status: string;
  storage_state: string;
  storage_object_ref: string;
}

const ENCRYPTION_CONTEXT_VERSION = 1;

function keyFromHex(keyHex: string): Buffer {
  const key = Buffer.from(keyHex, "hex");
  if (key.length !== 32) {
    throw new Error("Clinical scribe audio encryption key must be 32 bytes");
  }
  return key;
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function audioAad(input: ClinicalScribeAudioObjectInput, version: number) {
  return Buffer.from(
    [
      "clinical-scribe-audio",
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
      input.sessionId,
      input.storageObjectRef,
      `v${version}`,
    ].join(":"),
    "utf8",
  );
}

function seal(bytes: Uint8Array, key: Buffer, aad: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);
  return {
    ciphertext: Buffer.concat([cipher.update(bytes), cipher.final()]),
    iv,
    authTag: cipher.getAuthTag(),
  };
}

export class PostgresClinicalScribeAudioStorage implements ClinicalScribeAudioStorage {
  private readonly key: Buffer;

  constructor(
    private readonly database: TransactionalSqlExecutor,
    encryptionKeyHex: string,
  ) {
    this.key = keyFromHex(encryptionKeyHex);
  }

  async checkReady(): Promise<void> {
    await this.database.query("SELECT 1", []);
  }

  async createEncryptedSessionContainer(
    input: CreateClinicalScribeStorageInput,
  ): Promise<{ storageObjectRef: string }> {
    const storageObjectRef = `scribe/${randomUUID()}`;
    const encrypted = seal(
      new Uint8Array(),
      this.key,
      audioAad({ ...input, storageObjectRef }, ENCRYPTION_CONTEXT_VERSION),
    );
    await this.database.query(
      `INSERT INTO clinical_scribe_audio_object (
         storage_object_ref, tenant_id, clinic_id, encounter_id, session_id,
         ciphertext, iv, auth_tag, expires_at, encryption_context_version
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        storageObjectRef,
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.sessionId,
        encrypted.ciphertext,
        encrypted.iv,
        encrypted.authTag,
        input.expiresAt,
        ENCRYPTION_CONTEXT_VERSION,
      ],
    );
    return { storageObjectRef };
  }

  async writeSessionAudio(
    input: WriteClinicalScribeAudioInput,
  ): Promise<{ replayed: boolean }> {
    return this.database.transaction(async (transaction) => {
      const idempotencyKeyHash = hash(
        [
          "clinical-scribe-audio-upload",
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.sessionId,
          input.idempotencyKey,
        ].join(":"),
      );
      const replay = await transaction.query<{ id: string }>(
        `SELECT id FROM clinical_scribe_audit_event
          WHERE tenant_id = $1 AND clinic_id = $2 AND session_id = $3
            AND event_type = 'SESSION_AUDIO_UPLOADED'
            AND idempotency_key_hash = $4`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.sessionId,
          idempotencyKeyHash,
        ],
      );
      if (replay.rows[0]) return { replayed: true };

      const session = await transaction.query<SessionRow>(
        `SELECT status, storage_state, storage_object_ref
           FROM clinical_scribe_session
          WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
            AND id = $4
          FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.sessionId,
        ],
      );
      const row = session.rows[0];
      if (!row || row.storage_object_ref !== input.storageObjectRef) {
        throw new AppError(
          404,
          "CLINICAL_SCRIBE_AUDIO_UNAVAILABLE",
          "未找到当前范围内的录音容器。",
          false,
        );
      }
      if (row.status !== "STOPPED" || row.storage_state !== "READY") {
        throw new AppError(
          409,
          "CLINICAL_SCRIBE_AUDIO_UPLOAD_NOT_ALLOWED",
          "当前录音会话状态不允许上传音频。",
          false,
        );
      }

      const encrypted = seal(
        input.bytes,
        this.key,
        audioAad(input, ENCRYPTION_CONTEXT_VERSION),
      );
      const result = await transaction.query<{ storage_object_ref: string }>(
        `UPDATE clinical_scribe_audio_object
            SET ciphertext = $6, iv = $7, auth_tag = $8,
                content_type = $9, file_name = $10,
                encryption_context_version = $11,
                updated_at = CURRENT_TIMESTAMP
          WHERE storage_object_ref = $1 AND tenant_id = $2 AND clinic_id = $3
            AND encounter_id = $4 AND session_id = $5
          RETURNING storage_object_ref`,
        [
          input.storageObjectRef,
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.sessionId,
          encrypted.ciphertext,
          encrypted.iv,
          encrypted.authTag,
          input.contentType,
          input.fileName,
          ENCRYPTION_CONTEXT_VERSION,
        ],
      );
      if (!result.rows[0]) {
        throw new AppError(
          404,
          "CLINICAL_SCRIBE_AUDIO_UNAVAILABLE",
          "未找到当前范围内的录音容器。",
          false,
        );
      }
      await transaction.query(
        `INSERT INTO clinical_scribe_audit_event (
          id, tenant_id, clinic_id, encounter_id, session_id, event_type,
          outcome, actor_id, actor_role, correlation_id,
          idempotency_key_hash, reference_hash
        ) VALUES ($1,$2,$3,$4,$5,'SESSION_AUDIO_UPLOADED','SUCCEEDED',$6,$7,$8,$9,$10)`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.sessionId,
          input.actor.id,
          input.actor.role,
          input.correlationId,
          idempotencyKeyHash,
          hash(
            [
              input.storageObjectRef,
              input.bytes.byteLength,
              input.contentType,
              input.fileName,
            ].join(":"),
          ),
        ],
      );
      return { replayed: false };
    });
  }

  async readSessionAudio(input: ClinicalScribeAudioObjectInput) {
    const result = await this.database.query<AudioRow>(
      `SELECT ciphertext, iv, auth_tag, content_type, file_name,
              encryption_context_version
         FROM clinical_scribe_audio_object
        WHERE storage_object_ref = $1 AND tenant_id = $2 AND clinic_id = $3
          AND encounter_id = $4 AND session_id = $5`,
      [
        input.storageObjectRef,
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.sessionId,
      ],
    );
    const row = result.rows[0];
    if (!row?.content_type || !row.file_name) {
      throw new AppError(
        409,
        "CLINICAL_SCRIBE_AUDIO_UNAVAILABLE",
        "录音音频尚未上传或不属于当前范围。",
        false,
      );
    }
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.key, row.iv);
      decipher.setAAD(audioAad(input, row.encryption_context_version));
      decipher.setAuthTag(row.auth_tag);
      const bytes = Buffer.concat([
        decipher.update(row.ciphertext),
        decipher.final(),
      ]);
      return {
        bytes: new Uint8Array(bytes),
        contentType: row.content_type,
        fileName: row.file_name,
      };
    } catch {
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_AUDIO_DECRYPT_FAILED",
        "录音音频解密失败，已阻止转写。",
        false,
      );
    }
  }

  async deleteSessionContainer(
    input: DeleteClinicalScribeStorageInput,
  ): Promise<void> {
    await this.database.query(
      `DELETE FROM clinical_scribe_audio_object
        WHERE storage_object_ref = $1 AND tenant_id = $2 AND clinic_id = $3
          AND encounter_id = $4 AND session_id = $5`,
      [
        input.storageObjectRef,
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.sessionId,
      ],
    );
  }
}
