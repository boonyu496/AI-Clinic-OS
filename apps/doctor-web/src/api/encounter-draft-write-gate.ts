export const DRAFT_WRITE_OUTCOME_UNKNOWN = "DRAFT_WRITE_OUTCOME_UNKNOWN";

export const encounterDraftWriteCopy = {
  blocked: "本接诊有处方写入结果待核实。未当作已保存。不能发起新的草稿写入。",
  tableReadOnly:
    "本表只读显示正式草稿。删除与改行请到处方签署页处理。本切片不在可见表发起第二条写入。",
  reconcileAction: "只读重新核对原操作",
  reconcileUnchanged:
    "只读核对仍不能证明原操作成功或失败。锁定保持。未当作已保存。",
  reconcileFailed: "只读核对失败。锁定保持。未当作已保存。",
  serverReceiptMissing:
    "服务端尚未提供按操作键的持久回执。不能把当前草稿或一次 GET 当作原写入终态。",
  inFlight: "本接诊正在写入处方草稿。结果尚未确认，不能并行写入。",
} as const;

export type EncounterDraftWriteGate = {
  encounterId: string;
  operationKey: string;
  kind: "l4-apply";
  phase: "in-flight" | "unverifiable";
};

const STORAGE_KEY = "clinic.encounter-draft-write-gate.v1";

type GateStore = Record<string, EncounterDraftWriteGate>;

let snapshot: GateStore = hydrate();
const listeners = new Set<() => void>();

function isGate(value: unknown): value is EncounterDraftWriteGate {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<EncounterDraftWriteGate>;
  return (
    typeof record.encounterId === "string" &&
    record.encounterId.length > 0 &&
    typeof record.operationKey === "string" &&
    record.operationKey.length > 0 &&
    record.kind === "l4-apply" &&
    (record.phase === "in-flight" || record.phase === "unverifiable")
  );
}

function promoteLostReceipt(
  gate: EncounterDraftWriteGate,
): EncounterDraftWriteGate {
  if (gate.phase === "in-flight") {
    return { ...gate, phase: "unverifiable" };
  }
  return gate;
}

function hydrate(): GateStore {
  if (typeof sessionStorage === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const next: GateStore = {};
    for (const [encounterId, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      if (!isGate(value) || value.encounterId !== encounterId) continue;
      next[encounterId] = promoteLostReceipt(value);
    }
    persist(next);
    return next;
  } catch {
    return {};
  }
}

function persist(next: GateStore) {
  if (typeof sessionStorage === "undefined") return;
  if (Object.keys(next).length === 0) {
    sessionStorage.removeItem(STORAGE_KEY);
    return;
  }
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

function emit() {
  persist(snapshot);
  for (const listener of listeners) listener();
}

export function subscribeEncounterDraftWriteGate(
  onStoreChange: () => void,
): () => void {
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

export function getEncounterDraftWriteGate(
  encounterId: string,
): EncounterDraftWriteGate | null {
  return snapshot[encounterId] ?? null;
}

export function l4ApplyOperationKey(
  encounterId: string,
  candidateId: string,
  attemptNonce: string,
): string {
  return `l4-apply:${encounterId}:${candidateId}:${attemptNonce}`;
}

export function blockedDraftWriteReason(
  encounterId: string,
): string | undefined {
  const gate = snapshot[encounterId];
  if (!gate) return undefined;
  const preface =
    gate.phase === "in-flight"
      ? encounterDraftWriteCopy.inFlight
      : encounterDraftWriteCopy.blocked;
  return `${preface} 原操作 ${gate.operationKey}。${encounterDraftWriteCopy.serverReceiptMissing}`;
}

export function beginEncounterDraftWrite(input: {
  encounterId: string;
  operationKey: string;
  kind: "l4-apply";
}): void {
  snapshot = {
    ...snapshot,
    [input.encounterId]: {
      encounterId: input.encounterId,
      operationKey: input.operationKey,
      kind: "l4-apply",
      phase: "in-flight",
    },
  };
  emit();
}

export function markEncounterDraftWriteUnverifiable(input: {
  encounterId: string;
  operationKey: string;
  kind: "l4-apply";
}): void {
  snapshot = {
    ...snapshot,
    [input.encounterId]: {
      encounterId: input.encounterId,
      operationKey: input.operationKey,
      kind: "l4-apply",
      phase: "unverifiable",
    },
  };
  emit();
}

export function confirmEncounterDraftWriteOutcome(
  encounterId: string,
  operationKey: string,
): void {
  const current = snapshot[encounterId];
  if (!current || current.operationKey !== operationKey) return;
  const next = { ...snapshot };
  delete next[encounterId];
  snapshot = next;
  emit();
}

export function isUnknownDraftWriteFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "ClinicApiError") {
    const code = "code" in error ? String(error.code) : "";
    return (
      code === DRAFT_WRITE_OUTCOME_UNKNOWN || code.endsWith("_OUTCOME_UNKNOWN")
    );
  }
  return /failed to execute ['"]json['"]|unexpected end of json|failed to fetch|networkerror|load failed|aborted/i.test(
    error.message,
  );
}

export function isDefiniteDraftWriteRejection(error: unknown): boolean {
  return error instanceof Error && error.name === "ClinicApiError"
    ? !isUnknownDraftWriteFailure(error)
    : false;
}

export function resetEncounterDraftWriteGateForTests(): void {
  snapshot = {};
  persist({});
  emit();
}

export function restoreEncounterDraftWriteGateFromStorageForTests(): void {
  snapshot = hydrate();
  emit();
}
