import { describe, expect, it } from "vitest";
import { InMemoryEncryptedClinicalScribeStorage } from "./in-memory-encrypted-clinical-scribe-storage.js";

describe("InMemoryEncryptedClinicalScribeStorage authenticated context", () => {
  it("fails closed when ciphertext scope metadata is changed", async () => {
    const storage = new InMemoryEncryptedClinicalScribeStorage();
    const context = { tenantId: "tenant-a", clinicId: "clinic-a" };
    const created = await storage.createEncryptedSessionContainer({
      context,
      encounterId: "enc-1",
      sessionId: "session-1",
      expiresAt: "2026-09-15T00:00:00.000Z",
    });
    await storage.writeSessionAudio({
      context,
      encounterId: "enc-1",
      sessionId: "session-1",
      storageObjectRef: created.storageObjectRef,
      actor: { id: "doctor-1", role: "DOCTOR" },
      correlationId: "corr-1",
      idempotencyKey: "upload-key-0001",
      bytes: new Uint8Array([1, 2, 3]),
      contentType: "audio/webm",
      fileName: "session.webm",
    });
    storage.inspectEncryptedContainer(created.storageObjectRef).tenantId =
      "tenant-b";
    await expect(
      storage.readSessionAudio({
        context: { tenantId: "tenant-b", clinicId: "clinic-a" },
        encounterId: "enc-1",
        sessionId: "session-1",
        storageObjectRef: created.storageObjectRef,
      }),
    ).rejects.toThrow();
  });
});

describe("InMemoryEncryptedClinicalScribeStorage", () => {
  it("stores only ciphertext and deletes the opaque container", async () => {
    const storage = new InMemoryEncryptedClinicalScribeStorage();
    const created = await storage.createEncryptedSessionContainer({
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      encounterId: "enc-1",
      sessionId: "session-1",
      expiresAt: "2026-09-07T10:00:00.000Z",
    });
    const encrypted = storage.inspectEncryptedContainer(
      created.storageObjectRef,
    );
    expect(encrypted.ciphertext.toString("utf8")).not.toContain("enc-1");
    expect(encrypted.iv).toHaveLength(12);
    expect(encrypted.authTag).toHaveLength(16);

    await storage.deleteSessionContainer({
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      encounterId: "enc-1",
      sessionId: "session-1",
      storageObjectRef: created.storageObjectRef,
    });
    expect(storage.hasContainer(created.storageObjectRef)).toBe(false);
  });
});
