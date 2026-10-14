import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as WriteGate from "./drug-erp-mapping-write-gate";
let gate: typeof WriteGate;
const key = "clinic.drug-erp-mapping-write-gate.v1";
const nonce = "12345678-1234-4234-8234-123456789abc";
beforeEach(async () => {
  sessionStorage.clear();
  vi.resetModules();
  gate = await import("./drug-erp-mapping-write-gate");
});
afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});
describe("same-tab mapping write latch", () => {
  it("persists only a minimal non-sensitive marker before permitting a request and rejects parallel writes", () => {
    const id = gate.beginDrugErpMappingWrite();
    expect(id).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual({
      version: 1,
      phase: "in-flight",
      nonce: id,
    });
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
  });
  it.each(["in-flight", "unknown"])(
    "restores %s as unresolved after module reload",
    async (phase) => {
      sessionStorage.setItem(key, JSON.stringify({ version: 1, phase, nonce }));
      vi.resetModules();
      gate = await import("./drug-erp-mapping-write-gate");
      expect(gate.getDrugErpMappingWriteGate()).toMatchObject({
        phase: "unknown",
        nonce,
      });
      expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
    },
  );
  it.each([
    "{",
    "null",
    "{}",
    JSON.stringify({ version: 2, phase: "unknown", nonce }),
    JSON.stringify({ version: 1, phase: "unknown", nonce, drug: "unexpected" }),
  ])("preserves a corrupt marker %s and refuses writing", async (raw) => {
    sessionStorage.setItem(key, raw);
    vi.resetModules();
    gate = await import("./drug-erp-mapping-write-gate");
    expect(gate.getDrugErpMappingWriteGate().phase).toBe("storage-unavailable");
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
    expect(sessionStorage.getItem(key)).toBe(raw);
  });
  it("refuses an unreadable marker before dispatch", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("READ_DENIED");
    });
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
    expect(gate.getDrugErpMappingWriteGate().phase).toBe("storage-unavailable");
  });
  it("refuses a write that storage silently drops", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
    expect(gate.getDrugErpMappingWriteGate().phase).toBe("storage-unavailable");
  });
  it("retains the pre-request marker when persisting unknown fails", async () => {
    const id = gate.beginDrugErpMappingWrite()!;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("WRITE_DENIED");
    });
    gate.markDrugErpMappingWriteUnknown(id);
    expect(gate.getDrugErpMappingWriteGate().phase).toBe("unknown");
    vi.restoreAllMocks();
    vi.resetModules();
    gate = await import("./drug-erp-mapping-write-gate");
    expect(gate.getDrugErpMappingWriteGate().phase).toBe("unknown");
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
  });
  it("rechecks and persists on each no-marker failure, then permits one fresh write when storage recovers", () => {
    const storage = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("WRITE_DENIED");
      });
    for (let i = 0; i < 2; i++) {
      expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
      expect(sessionStorage.getItem(key)).toBeNull();
      expect(gate.getDrugErpMappingWriteGate()).toEqual({
        phase: "storage-unavailable",
        retryableBeforeDispatch: true,
      });
    }
    expect(storage).toHaveBeenCalledTimes(2);
    storage.mockRestore();
    expect(gate.beginDrugErpMappingWrite()).toBeTruthy();
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
  });
  it("does not overwrite a corrupt marker inserted before a pre-dispatch retry", () => {
    const storage = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {});
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
    storage.mockRestore();
    sessionStorage.setItem(key, "{broken");
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
    expect(gate.getDrugErpMappingWriteGate()).toEqual({
      phase: "storage-unavailable",
    });
    expect(sessionStorage.getItem(key)).toBe("{broken");
  });
  it("does not allow retry if a marker landed before setItem threw", () => {
    const original = Storage.prototype.setItem;
    const storage = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(function (this: Storage, k, value) {
        original.call(this, k, value);
        throw new Error("AFTER_WRITE");
      });
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
    storage.mockRestore();
    const raw = sessionStorage.getItem(key);
    expect(raw).not.toBeNull();
    expect(
      gate.getDrugErpMappingWriteGate().retryableBeforeDispatch,
    ).toBeUndefined();
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
    expect(sessionStorage.getItem(key)).toBe(raw);
  });
  it("does not treat an unreadable post-write check as proof that no marker landed", () => {
    const original = Storage.prototype.getItem;
    let reads = 0;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
      this: Storage,
      k,
    ) {
      if (++reads > 1) throw new Error("READ_DENIED");
      return original.call(this, k);
    });
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
    expect(gate.getDrugErpMappingWriteGate()).toEqual({
      phase: "storage-unavailable",
    });
    vi.restoreAllMocks();
    expect(sessionStorage.getItem(key)).not.toBeNull();
    expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
  });
  it("releases only the same nonce after a verified known outcome", () => {
    const id = gate.beginDrugErpMappingWrite()!;
    gate.finishKnownDrugErpMappingWrite("OTHER");
    expect(sessionStorage.getItem(key)).not.toBeNull();
    gate.finishKnownDrugErpMappingWrite(id);
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(gate.getDrugErpMappingWriteGate().phase).toBe("idle");
    expect(gate.beginDrugErpMappingWrite()).toBeTruthy();
  });
  it("does not clear a replacement marker on a late receipt", () => {
    const id = gate.beginDrugErpMappingWrite()!;
    sessionStorage.setItem(
      key,
      JSON.stringify({ version: 1, phase: "unknown", nonce }),
    );
    gate.finishKnownDrugErpMappingWrite(id);
    expect(JSON.parse(sessionStorage.getItem(key)!).nonce).toBe(nonce);
    expect(gate.getDrugErpMappingWriteGate().phase).toBe("storage-unavailable");
  });
  it.each(["throws", "silently drops"])(
    "stays blocked when removal %s",
    (kind) => {
      const id = gate.beginDrugErpMappingWrite()!;
      vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
        if (kind === "throws") throw new Error("REMOVE_DENIED");
      });
      gate.finishKnownDrugErpMappingWrite(id);
      expect(sessionStorage.getItem(key)).not.toBeNull();
      expect(gate.getDrugErpMappingWriteGate().phase).toBe(
        "storage-unavailable",
      );
      expect(gate.beginDrugErpMappingWrite()).toBeUndefined();
    },
  );
  it("does not infer rejection from status or a code without its expected status", () => {
    expect(gate.isDefiniteDrugErpMappingRejection("REQUEST_FAILED", 409)).toBe(
      false,
    );
    expect(
      gate.isDefiniteDrugErpMappingRejection("VALIDATION_ERROR", 500),
    ).toBe(false);
    expect(
      gate.isDefiniteDrugErpMappingRejection(
        "DRUG_ERP_UNIT_BASIS_MISMATCH",
        409,
      ),
    ).toBe(true);
  });
});
