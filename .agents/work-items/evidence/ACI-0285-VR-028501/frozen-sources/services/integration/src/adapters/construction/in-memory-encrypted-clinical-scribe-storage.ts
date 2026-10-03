import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { AppError } from "../../errors.js";
import type {
  ClinicalScribeAudioStorage,
  CreateClinicalScribeStorageInput,
  DeleteClinicalScribeStorageInput,
  ClinicalScribeAudioObjectInput,
  WriteClinicalScribeAudioInput,
} from "../../ports/clinical-scribe-audio-storage.js";

interface EncryptedContainer {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
  tenantId: string;
  clinicId: string;
  encounterId: string;
  sessionId: string;
  contentType?: string;
  fileName?: string;
}

function audioAad(input: ClinicalScribeAudioObjectInput): Buffer {
  return Buffer.from(
    [
      "clinical-scribe-audio",
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
      input.sessionId,
      input.storageObjectRef,
      "v1",
    ].join(":"),
    "utf8",
  );
}

/**
 * Test/construction-only encrypted container adapter. The per-instance key is
 * never persisted with ciphertext and this adapter is not a production KMS.
 */
export class InMemoryEncryptedClinicalScribeStorage implements ClinicalScribeAudioStorage {
  private readonly key = randomBytes(32);
  private readonly containers = new Map<string, EncryptedContainer>();
  failCreate = false;
  failDelete = false;
  failAudit = false;
  readonly uploadAuditEvents: Array<{
    sessionId: string;
    actorId: string;
    correlationId: string;
  }> = [];
  private readonly uploadReceipts = new Set<string>();

  async checkReady(): Promise<void> {
    if (this.failCreate) {
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_STORAGE_UNAVAILABLE",
        "录音加密存储暂不可用。",
        true,
      );
    }
  }

  async createEncryptedSessionContainer(
    input: CreateClinicalScribeStorageInput,
  ): Promise<{ storageObjectRef: string }> {
    await this.checkReady();
    const storageObjectRef = `scribe/${randomUUID()}`;
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(audioAad({ ...input, storageObjectRef }));
    const marker = Buffer.from(
      JSON.stringify({
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        expiresAt: input.expiresAt,
      }),
      "utf8",
    );
    const ciphertext = Buffer.concat([cipher.update(marker), cipher.final()]);
    this.containers.set(storageObjectRef, {
      ciphertext,
      iv,
      authTag: cipher.getAuthTag(),
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: input.sessionId,
    });
    return { storageObjectRef };
  }

  async writeSessionAudio(
    input: WriteClinicalScribeAudioInput,
  ): Promise<{ replayed: boolean }> {
    const receipt = [
      input.context.tenantId,
      input.context.clinicId,
      input.sessionId,
      input.idempotencyKey,
    ].join(":");
    if (this.uploadReceipts.has(receipt)) return { replayed: true };
    const current = this.requireScoped(input);
    if (this.failAudit) {
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_AUDIT_UNAVAILABLE",
        "录音上传审计暂不可用，已阻止保存。",
        true,
      );
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(audioAad(input));
    const ciphertext = Buffer.concat([
      cipher.update(input.bytes),
      cipher.final(),
    ]);
    this.containers.set(input.storageObjectRef, {
      ...current,
      ciphertext,
      iv,
      authTag: cipher.getAuthTag(),
      contentType: input.contentType,
      fileName: input.fileName,
    });
    this.uploadReceipts.add(receipt);
    this.uploadAuditEvents.push({
      sessionId: input.sessionId,
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
    return { replayed: false };
  }

  async readSessionAudio(input: ClinicalScribeAudioObjectInput) {
    const current = this.requireScoped(input);
    if (!current.contentType || !current.fileName) {
      throw new AppError(
        409,
        "CLINICAL_SCRIBE_AUDIO_UNAVAILABLE",
        "录音音频尚未上传。",
        false,
      );
    }
    const decipher = createDecipheriv("aes-256-gcm", this.key, current.iv);
    decipher.setAAD(audioAad(input));
    decipher.setAuthTag(current.authTag);
    const bytes = Buffer.concat([
      decipher.update(current.ciphertext),
      decipher.final(),
    ]);
    return {
      bytes: new Uint8Array(bytes),
      contentType: current.contentType,
      fileName: current.fileName,
    };
  }

  async deleteSessionContainer(
    input: DeleteClinicalScribeStorageInput,
  ): Promise<void> {
    if (this.failDelete) {
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_STORAGE_DELETE_FAILED",
        "录音存储删除失败，已进入人工处置。",
        true,
      );
    }
    if (this.containers.has(input.storageObjectRef)) {
      this.requireScoped(input);
    }
    this.containers.delete(input.storageObjectRef);
  }

  inspectEncryptedContainer(storageObjectRef: string): EncryptedContainer {
    const value = this.containers.get(storageObjectRef);
    if (!value) throw new Error("Encrypted container not found");
    return value;
  }

  hasContainer(storageObjectRef: string): boolean {
    return this.containers.has(storageObjectRef);
  }

  containerCount(): number {
    return this.containers.size;
  }

  private requireScoped(
    input: ClinicalScribeAudioObjectInput,
  ): EncryptedContainer {
    const value = this.containers.get(input.storageObjectRef);
    if (
      !value ||
      value.tenantId !== input.context.tenantId ||
      value.clinicId !== input.context.clinicId ||
      value.encounterId !== input.encounterId ||
      value.sessionId !== input.sessionId
    ) {
      throw new AppError(
        404,
        "CLINICAL_SCRIBE_AUDIO_UNAVAILABLE",
        "未找到当前范围内的录音音频。",
        false,
      );
    }
    return value;
  }
}
