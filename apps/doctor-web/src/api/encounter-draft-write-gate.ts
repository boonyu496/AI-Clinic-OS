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
    "只读核对请用原操作键查询点选回执。不能把当前草稿 GET 或一次主观勾选当作原写入终态。",
  inFlight: "本接诊正在写入处方草稿。结果尚未确认，不能并行写入。",
  liveRecoveryBlocked:
    "LIVE/RECOVERY BLOCKED：本标签页只能失败关闭。服务端可按原操作键重放点选回执并对草稿做版本 CAS；跨标签互斥仍靠写门禁与版本冲突，不是生产级自动恢复。",
  paperContinuity:
    "数字草稿写入结果不明时，请用纸质处方或口头医嘱继续诊疗，并保留下方原操作 ID 供对账。病历手写、收费和发药不因此自动执行。不要为了继续开方而换新操作键重试。",
  viewDraftAction: "查看当前草稿（只读，不能在待核实时保存）",
} as const;

export type EncounterDraftWriteKind = "l4-apply" | "rx-draft";

export type EncounterDraftWriteGate = {
  encounterId: string;
  operationKey: string;
  kind: EncounterDraftWriteKind;
  phase: "in-flight" | "unverifiable";
  payloadDigest?: string;
};

const STORAGE_KEY = "clinic.encounter-draft-write-gate.v1";

const DEFINITE_PRE_WRITE_REJECTION_CODES = new Set([
  "VALIDATION_ERROR",
  "MEDICATION_CANDIDATE_ACCESS_FORBIDDEN",
  "MEDICATION_CANDIDATE_NOT_FOUND",
  "MEDICATION_CANDIDATE_BLOCKED",
  "MEDICATION_CANDIDATE_CATALOG_UNBOUND",
  "MEDICATION_CANDIDATE_PATIENT_SCOPE_MISMATCH",
  "PRESCRIPTION_ACCESS_FORBIDDEN",
  "PRESCRIPTION_SIGN_FORBIDDEN",
  "PRESCRIPTION_ALREADY_SIGNED",
  "PRESCRIPTION_LINE_INCOMPLETE",
  "PRESCRIPTION_DRAFT_NOT_FOUND",
]);

const DEFINITE_HTTP_STATUS = new Set([400, 401, 403, 404, 409]);

type GateStore = Record<string, EncounterDraftWriteGate>;

let snapshot: GateStore = hydrate();
const listeners = new Set<() => void>();

function isKind(value: unknown): value is EncounterDraftWriteKind {
  return value === "l4-apply" || value === "rx-draft";
}

function isGate(value: unknown): value is EncounterDraftWriteGate {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<EncounterDraftWriteGate>;
  return (
    typeof record.encounterId === "string" &&
    record.encounterId.length > 0 &&
    typeof record.operationKey === "string" &&
    record.operationKey.length > 0 &&
    isKind(record.kind) &&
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
  try {
    if (Object.keys(next).length === 0) {
      sessionStorage.removeItem(STORAGE_KEY);
      return;
    }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Keep the in-memory lock even if sessionStorage is unavailable.
  }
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
  const raw = `l4-apply:${encounterId}:${candidateId}:${attemptNonce}`;
  if (raw.length <= 128) {
    return raw;
  }
  const shortNonce = attemptNonce.replace(/-/g, "").slice(0, 8);
  const compact = `l4-apply:${encounterId}:${candidateId}:${shortNonce}`;
  if (compact.length <= 128) {
    return compact;
  }
  const prefix = `l4-apply:${encounterId}:`;
  const suffix = `:${shortNonce}`;
  const allowedCandLen = Math.max(8, 128 - prefix.length - suffix.length);
  const safeCandidateId = candidateId.slice(0, allowedCandLen);
  return `${prefix}${safeCandidateId}${suffix}`.slice(0, 128);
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
  return `${preface} 原操作 ${gate.operationKey}。${encounterDraftWriteCopy.serverReceiptMissing} ${encounterDraftWriteCopy.liveRecoveryBlocked}`;
}

export function beginEncounterDraftWrite(input: {
  encounterId: string;
  operationKey: string;
  kind: EncounterDraftWriteKind;
  payloadDigest?: string;
}): boolean {
  if (snapshot[input.encounterId]) return false;
  snapshot = {
    ...snapshot,
    [input.encounterId]: {
      encounterId: input.encounterId,
      operationKey: input.operationKey,
      kind: input.kind,
      phase: "in-flight",
      ...(input.payloadDigest ? { payloadDigest: input.payloadDigest } : {}),
    },
  };
  emit();
  return true;
}

export function markEncounterDraftWriteUnverifiable(input: {
  encounterId: string;
  operationKey: string;
  kind: EncounterDraftWriteKind;
  payloadDigest?: string;
}): void {
  const current = snapshot[input.encounterId];
  if (current && current.operationKey !== input.operationKey) return;
  const payloadDigest = input.payloadDigest ?? current?.payloadDigest;
  snapshot = {
    ...snapshot,
    [input.encounterId]: {
      encounterId: input.encounterId,
      operationKey: input.operationKey,
      kind: current?.kind ?? input.kind,
      phase: "unverifiable",
      ...(payloadDigest ? { payloadDigest } : {}),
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

function clinicApiErrorFields(
  error: unknown,
): { code: string; status?: number } | undefined {
  if (!(error instanceof Error) || error.name !== "ClinicApiError") {
    return undefined;
  }
  const code = "code" in error ? String(error.code) : "";
  const statusValue = "status" in error ? error.status : undefined;
  const status =
    typeof statusValue === "number" && Number.isInteger(statusValue)
      ? statusValue
      : undefined;
  return { code, ...(status !== undefined ? { status } : {}) };
}

export function isUnknownDraftWriteFailure(error: unknown): boolean {
  return !isDefiniteDraftWriteRejection(error);
}

export function isDefiniteDraftWriteRejection(error: unknown): boolean {
  const fields = clinicApiErrorFields(error);
  if (!fields) return false;
  if (
    fields.code === DRAFT_WRITE_OUTCOME_UNKNOWN ||
    fields.code.endsWith("_OUTCOME_UNKNOWN")
  ) {
    return false;
  }
  if (!DEFINITE_PRE_WRITE_REJECTION_CODES.has(fields.code)) return false;
  if (fields.status === undefined || !DEFINITE_HTTP_STATUS.has(fields.status)) {
    return false;
  }
  return true;
}

export function draftWritePayloadDigest(value: unknown): string {
  const raw = JSON.stringify(value);
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${raw.length}:${(hash >>> 0).toString(16)}`;
}

export function readMedicationCandidateApplyReceipt(payload: unknown):
  | {
      ok: true;
      value: {
        signed: false;
        draftOnly: true;
        formalState: "blocked";
        prescription: { id: string; encounterId: string; version: number };
      };
    }
  | { ok: false; reason: string } {
  if (!payload || typeof payload !== "object") {
    return { ok: false, reason: "apply 响应不是对象" };
  }
  const data = (payload as { data?: unknown }).data;
  if (!data || typeof data !== "object") {
    return { ok: false, reason: "apply 缺少有效 data" };
  }
  const record = data as Record<string, unknown>;
  if (record.signed !== false) {
    return { ok: false, reason: "apply 回执 signed 不是 false" };
  }
  if (record.draftOnly !== true) {
    return { ok: false, reason: "apply 回执 draftOnly 不是 true" };
  }
  if (record.formalState !== "blocked") {
    return { ok: false, reason: "apply 回执 formalState 不是 blocked" };
  }
  const prescription = record.prescription;
  if (!prescription || typeof prescription !== "object") {
    return { ok: false, reason: "apply 回执缺少处方身份" };
  }
  const rx = prescription as Record<string, unknown>;
  if (typeof rx.id !== "string" || rx.id.length === 0) {
    return { ok: false, reason: "apply 回执缺少处方 id" };
  }
  if (typeof rx.encounterId !== "string" || rx.encounterId.length === 0) {
    return { ok: false, reason: "apply 回执缺少 encounterId" };
  }
  if (typeof rx.version !== "number" || !Number.isFinite(rx.version)) {
    return { ok: false, reason: "apply 回执缺少处方 version" };
  }
  return {
    ok: true,
    value: {
      signed: false,
      draftOnly: true,
      formalState: "blocked",
      prescription: {
        id: rx.id,
        encounterId: rx.encounterId,
        version: rx.version,
      },
    },
  };
}

export function readPrescriptionDraftSaveReceipt(
  payload: unknown,
):
  | { ok: true; prescription: Record<string, unknown> }
  | { ok: false; reason: string } {
  if (!payload || typeof payload !== "object") {
    return { ok: false, reason: "草稿保存响应不是对象" };
  }
  const data = (payload as { data?: unknown }).data;
  if (!data || typeof data !== "object") {
    return { ok: false, reason: "草稿保存缺少有效 data" };
  }
  const prescription = (data as { prescription?: unknown }).prescription;
  if (!prescription || typeof prescription !== "object") {
    return { ok: false, reason: "草稿保存缺少处方对象" };
  }
  const rx = prescription as Record<string, unknown>;
  if (typeof rx.id !== "string" || rx.id.length === 0) {
    return { ok: false, reason: "草稿保存缺少处方 id" };
  }
  if (typeof rx.encounterId !== "string" || rx.encounterId.length === 0) {
    return { ok: false, reason: "草稿保存缺少 encounterId" };
  }
  if (typeof rx.version !== "number" || !Number.isFinite(rx.version)) {
    return { ok: false, reason: "草稿保存缺少 version" };
  }
  if (!Array.isArray(rx.lines) || rx.lines.length < 1) {
    return { ok: false, reason: "草稿保存缺少处方行" };
  }
  return { ok: true, prescription: rx };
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
