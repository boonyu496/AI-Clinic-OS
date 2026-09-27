/** UI backpressure only; server scope/actor/operation checks remain authoritative.
 * Minimal references in module memory, never browser storage. */
export interface PendingEncounterStart {
  phase: "PATIENT_CONFIRM" | "ENCOUNTER_START";
  patientId: string;
  confirmationId?: string;
  idempotencyKey: string;
  state: "IN_PROGRESS" | "OUTCOME_UNKNOWN" | "RETRY_ORIGINAL";
}
let pending: PendingEncounterStart | undefined;
const listeners = new Set<() => void>();
export function readPendingEncounterStart() {
  return pending;
}
export function subscribeEncounterStart(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function set(value: PendingEncounterStart | undefined) {
  pending = value;
  for (const listener of listeners) listener();
}
export function beginEncounterStart(
  input: Omit<PendingEncounterStart, "state">,
): boolean {
  if (
    pending &&
    !(
      pending.state === "RETRY_ORIGINAL" &&
      pending.phase === input.phase &&
      pending.patientId === input.patientId &&
      pending.confirmationId === input.confirmationId &&
      pending.idempotencyKey === input.idempotencyKey
    )
  )
    return false;
  set({ ...input, state: "IN_PROGRESS" });
  return true;
}
export function markEncounterStartUnknown() {
  if (pending) set({ ...pending, state: "OUTCOME_UNKNOWN" });
}
export function allowOriginalEncounterStartRetry() {
  if (pending) set({ ...pending, state: "RETRY_ORIGINAL" });
}
export function finishEncounterStart() {
  set(undefined);
}
