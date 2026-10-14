// A same-tab client safety latch, not a server authorization or operation receipt.
// No scope, drug, patient, payload, or credential is persisted.
const storageKey = "clinic.drug-erp-mapping-write-gate.v1";
type Phase = "idle" | "in-flight" | "unknown" | "storage-unavailable";
type Snapshot = {
  phase: Phase;
  nonce?: string;
  retryableBeforeDispatch?: true;
};
let snapshot: Snapshot = hydrate();
const listeners = new Set<() => void>();

function hydrate(): Snapshot {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (raw === null) return { phase: "idle" };
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object")
      return { phase: "storage-unavailable" };
    const data = value as Record<string, unknown>;
    if (
      data.version !== 1 ||
      !["in-flight", "unknown"].includes(String(data.phase)) ||
      typeof data.nonce !== "string" ||
      !/^[0-9a-f-]{36}$/.test(data.nonce) ||
      Object.keys(data).length !== 3
    ) {
      return { phase: "storage-unavailable" };
    }
    // A restored in-flight request has no verified terminal receipt here.
    return { phase: "unknown", nonce: data.nonce };
  } catch {
    return { phase: "storage-unavailable" };
  }
}

function update(next: Snapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}
export function getDrugErpMappingWriteGate(): Snapshot {
  return snapshot;
}
export function subscribeDrugErpMappingWriteGate(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function beginDrugErpMappingWrite(): string | undefined {
  if (snapshot.phase !== "idle" && !snapshot.retryableBeforeDispatch)
    return undefined;
  const prior = hydrate();
  if (prior.phase !== "idle") {
    update(prior);
    return undefined;
  }
  const nonce = crypto.randomUUID();
  const raw = JSON.stringify({ version: 1, phase: "in-flight", nonce });
  try {
    window.sessionStorage.setItem(storageKey, raw);
    if (window.sessionStorage.getItem(storageKey) !== raw)
      throw new Error("MARKER_NOT_PERSISTED");
  } catch {
    // Nothing was dispatched. Retry only when a fresh read proves no marker
    // landed; never clear a partially written, corrupt, or unreadable marker.
    const stored = hydrate();
    update(
      stored.phase === "idle"
        ? { phase: "storage-unavailable", retryableBeforeDispatch: true }
        : stored,
    );
    return undefined;
  }
  update({ phase: "in-flight", nonce });
  return nonce;
}

export function drugErpMappingWriteBlockedMessage(): string {
  return snapshot.retryableBeforeDispatch
    ? "本次未发送对应请求。恢复记录未能保存；请检查浏览器存储后重试。"
    : "本次未发送对应请求。原操作待核实或恢复记录无法可靠保存；请先只读核对，不要重复提交。";
}

export function markDrugErpMappingWriteUnknown(nonce: string) {
  if (snapshot.nonce !== nonce) return;
  try {
    const stored = hydrate();
    if (stored.nonce !== nonce) {
      update({ phase: "storage-unavailable", nonce });
      return;
    }
    window.sessionStorage.setItem(
      storageKey,
      JSON.stringify({ version: 1, phase: "unknown", nonce }),
    );
  } catch {
    // The pre-request in-flight marker remains a block after reload.
  }
  update({ phase: "unknown", nonce });
}

export function finishKnownDrugErpMappingWrite(nonce: string) {
  if (snapshot.nonce !== nonce) return;
  try {
    if (hydrate().nonce !== nonce) throw new Error("MARKER_CHANGED");
    window.sessionStorage.removeItem(storageKey);
    if (window.sessionStorage.getItem(storageKey) !== null)
      throw new Error("MARKER_NOT_REMOVED");
  } catch {
    update({ phase: "storage-unavailable", nonce });
    return;
  }
  update({ phase: "idle" });
}

export function isDefiniteDrugErpMappingRejection(
  code: string,
  status?: number,
) {
  return (
    [400, 401, 403, 404, 409, 502, 503].includes(status ?? 0) &&
    [
      "VALIDATION_ERROR",
      "FORBIDDEN",
      "UNAUTHORIZED",
      "DRUG_NOT_FOUND",
      "DRUG_ERP_UNIT_READER_UNCONFIGURED",
      "DRUG_ERP_UNIT_BASIS_UNAVAILABLE",
      "DRUG_ERP_UNIT_BASIS_INVALID",
      "DRUG_ERP_UNIT_BASIS_SCOPE_MISMATCH",
      "DRUG_ERP_UNIT_BASIS_STALE",
      "DRUG_ERP_UNIT_BASIS_MISMATCH",
      "DRUG_CLINICAL_UNIT_PROFILE_NOT_ESTABLISHED",
      "DRUG_ERP_CLINICAL_UNIT_NOT_ESTABLISHED",
      "DRUG_ERP_CLINICAL_UNIT_CONFLICT",
      "DRUG_ERP_MAPPING_AUDIT_FAILED",
    ].includes(code)
  );
}
