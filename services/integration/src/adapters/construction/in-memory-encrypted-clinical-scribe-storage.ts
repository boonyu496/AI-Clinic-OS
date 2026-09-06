import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { AppError } from "../../errors.js";
import type {
  ClinicalScribeAudioStorage,
  CreateClinicalScribeStorageInput,
  DeleteClinicalScribeStorageInput,
} from "../../ports/clinical-scribe-audio-storage.js";

interface EncryptedContainer {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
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
    });
    return { storageObjectRef };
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
}
