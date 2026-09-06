import { describe, expect, it } from "vitest";
import { InMemoryEncryptedClinicalScribeStorage } from "./in-memory-encrypted-clinical-scribe-storage.js";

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
