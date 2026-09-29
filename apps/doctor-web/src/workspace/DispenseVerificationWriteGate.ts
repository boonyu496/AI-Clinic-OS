/** Only an opaque operation key is retained for this browser session. */
export interface DispenseVerificationWriteGate {
  encounterId: string;
  operationKey: string;
  phase: "in-flight" | "unverifiable";
}

export type DispenseVerificationGateRead =
  DispenseVerificationWriteGate | "UNAVAILABLE" | null;

function storageKey(encounterId: string): string {
  return `clinic.dispense-verification-write-gate.v1:${encodeURIComponent(encounterId)}`;
}

function isGate(
  value: unknown,
  encounterId: string,
): value is DispenseVerificationWriteGate {
  if (!value || typeof value !== "object") return false;
  const gate = value as Partial<DispenseVerificationWriteGate>;
  return (
    gate.encounterId === encounterId &&
    typeof gate.operationKey === "string" &&
    /^rx-dispense:[0-9a-f-]{36}$/.test(gate.operationKey) &&
    (gate.phase === "in-flight" || gate.phase === "unverifiable")
  );
}

export function readDispenseVerificationWriteGate(
  encounterId: string,
): DispenseVerificationGateRead {
  if (typeof sessionStorage === "undefined") return "UNAVAILABLE";
  try {
    const raw = sessionStorage.getItem(storageKey(encounterId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isGate(parsed, encounterId) ? parsed : "UNAVAILABLE";
  } catch {
    return "UNAVAILABLE";
  }
}

export function beginDispenseVerificationWrite(
  encounterId: string,
  operationKey: string,
): boolean {
  if (readDispenseVerificationWriteGate(encounterId) !== null) return false;
  if (typeof sessionStorage === "undefined") return false;
  const gate: DispenseVerificationWriteGate = {
    encounterId,
    operationKey,
    phase: "in-flight",
  };
  try {
    sessionStorage.setItem(storageKey(encounterId), JSON.stringify(gate));
    return isGate(readDispenseVerificationWriteGate(encounterId), encounterId);
  } catch {
    return false;
  }
}

export function markDispenseVerificationUnverifiable(
  encounterId: string,
  operationKey: string,
): void {
  const current = readDispenseVerificationWriteGate(encounterId);
  if (!current || current === "UNAVAILABLE") return;
  if (current.operationKey !== operationKey) return;
  try {
    sessionStorage.setItem(
      storageKey(encounterId),
      JSON.stringify({ ...current, phase: "unverifiable" }),
    );
  } catch {
    // The original in-flight gate remains; it is treated as unresolved on reload.
  }
}

export function clearDispenseVerificationWriteGate(
  encounterId: string,
  operationKey: string,
): void {
  const current = readDispenseVerificationWriteGate(encounterId);
  if (!current || current === "UNAVAILABLE") return;
  if (current.operationKey !== operationKey) return;
  try {
    sessionStorage.removeItem(storageKey(encounterId));
  } catch {
    // Retain the lock when browser storage cannot confirm the removal.
  }
}

export function isDefiniteDispenseRejection(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    name?: unknown;
    status?: unknown;
    code?: unknown;
  };
  if (candidate.name !== "ClinicApiError") return false;
  if (candidate.code === "IDEMPOTENCY_KEY_REUSE") return false;
  if (candidate.code === "DISPENSE_AUDIT_FAILED") return true;
  return (
    typeof candidate.status === "number" &&
    [400, 401, 403, 404, 409].includes(candidate.status)
  );
}
