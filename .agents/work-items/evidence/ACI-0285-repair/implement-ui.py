from pathlib import Path
r=Path.cwd();p=r/'apps/doctor-web/src/api/encounter-start-recovery.ts';p.write_text('''/** UI backpressure only; server scope/actor/operation checks remain authoritative.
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
export function readPendingEncounterStart() { return pending; }
export function subscribeEncounterStart(listener: () => void) {
  listeners.add(listener); return () => { listeners.delete(listener); };
}
function set(value: PendingEncounterStart | undefined) {
  pending = value; for (const listener of listeners) listener();
}
export function beginEncounterStart(input: Omit<PendingEncounterStart, "state">): boolean {
  if (pending && !(pending.state === "RETRY_ORIGINAL" && pending.phase === input.phase && pending.patientId === input.patientId && pending.confirmationId === input.confirmationId && pending.idempotencyKey === input.idempotencyKey)) return false;
  set({ ...input, state: "IN_PROGRESS" }); return true;
}
export function markEncounterStartUnknown() {
  if (pending) set({ ...pending, state: "OUTCOME_UNKNOWN" });
}
export function allowOriginalEncounterStartRetry() {
  if (pending) set({ ...pending, state: "RETRY_ORIGINAL" });
}
export function finishEncounterStart() { set(undefined); }
''')
p=r/'apps/doctor-web/src/api/clinic-api.ts';s=p.read_text();s='''import {
  beginEncounterStart, readPendingEncounterStart, markEncounterStartUnknown,
  finishEncounterStart, allowOriginalEncounterStartRetry,
} from "./encounter-start-recovery";
'''+s
pos=s.index('export async function confirmPatient(');end=s.index('export async function registerPatient(',pos)
s=s[:pos]+'''function startRecoveryError(): ClinicApiError {
  return new ClinicApiError("ENCOUNTER_START_OUTCOME_UNKNOWN", "原操作尚未核实，请保留操作编号并先核对原操作，不能另建接诊。");
}
function definiteStartRejection(error: unknown): boolean {
  return error instanceof ClinicApiError && !error.code.includes("OUTCOME_UNKNOWN") && (
    (error.status !== undefined && error.status >= 400 && error.status < 500) ||
    error.code === "PATIENT_CONFIRMATION_AUDIT_FAILED" || error.code === "PATIENT_CONFIRMATION_BINDING_AUDIT_FAILED" ||
    error.code === "PATIENT_CONFIRMATION_GATE_UNCONFIGURED" || error.code === "CLINICAL_PLATFORM_UNCONFIGURED"
  );
}
function validConfirmation(value: PatientConfirmationReceipt, patientId: string): PatientConfirmationReceipt {
  if (!value || value.patientId !== patientId || !/^[0-9a-f-]{36}$/i.test(value.id) || !Number.isFinite(Date.parse(value.expiresAt))) throw startRecoveryError();
  return value;
}
function validStartedEncounter(value: EncounterSummary, patientId: string): EncounterSummary {
  if (!value || value.patientId !== patientId || !/^[A-Za-z0-9.-]{1,64}$/.test(value.id) || value.status !== "in-progress" || !Number.isFinite(Date.parse(value.startedAt))) throw startRecoveryError();
  return value;
}
export async function confirmPatient(patientId: string, idempotencyKey: string): Promise<PatientConfirmationReceipt> {
  if (!beginEncounterStart({ phase: "PATIENT_CONFIRM", patientId, idempotencyKey })) throw startRecoveryError();
  try {
    const response = await apiRequest<{ data: { confirmation: PatientConfirmationReceipt } }>(`/v1/patients/${encodeURIComponent(patientId)}/confirm`, {
      method: "POST", headers: { "Idempotency-Key": idempotencyKey },
    });
    const confirmation = validConfirmation(response.data.confirmation, patientId);
    finishEncounterStart(); return confirmation;
  } catch (error) {
    if (definiteStartRejection(error)) finishEncounterStart(); else markEncounterStartUnknown();
    throw error;
  }
}

export async function reconcilePendingEncounterStart(): Promise<{ status: "SUCCEEDED" | "CONFIRMED_ABSENT"; encounter?: EncounterSummary }> {
  const original = readPendingEncounterStart();
  if (!original || original.state === "IN_PROGRESS") throw startRecoveryError();
  const path = original.phase === "PATIENT_CONFIRM" ? `/v1/patients/${encodeURIComponent(original.patientId)}/confirm/reconcile` : "/v1/encounters/start/reconcile";
  const response = await apiRequest<{ data: { status: "SUCCEEDED" | "CONFIRMED_ABSENT"; confirmation?: PatientConfirmationReceipt; encounter?: EncounterSummary } }>(path, {
    method: "POST", headers: { "Idempotency-Key": original.idempotencyKey, "Content-Type": "application/json" },
    ...(original.phase === "ENCOUNTER_START" ? { body: JSON.stringify({ patientId: original.patientId, confirmationId: original.confirmationId }) } : {}),
  });
  if (response.data.status === "CONFIRMED_ABSENT") {
    allowOriginalEncounterStartRetry(); return { status: "CONFIRMED_ABSENT" };
  }
  if (response.data.status !== "SUCCEEDED") throw startRecoveryError();
  if (original.phase === "PATIENT_CONFIRM") {
    validConfirmation(response.data.confirmation!, original.patientId);
    finishEncounterStart(); return { status: "SUCCEEDED" };
  }
  const encounter = validStartedEncounter(response.data.encounter!, original.patientId);
  finishEncounterStart(); return { status: "SUCCEEDED", encounter };
}
export async function retryPendingEncounterStart(): Promise<void> {
  const original = readPendingEncounterStart();
  if (!original || original.state !== "RETRY_ORIGINAL") throw startRecoveryError();
  if (original.phase === "PATIENT_CONFIRM") await confirmPatient(original.patientId, original.idempotencyKey);
  else await startEncounter(original.patientId, original.confirmationId!, original.idempotencyKey);
}

'''+s[end:]
a=s.index('export async function startEncounter(');b=s.index('\nexport type AppointmentStatus',a)
s=s[:a]+'''export async function startEncounter(patientId: string, confirmationId: string, idempotencyKey: string): Promise<EncounterSummary> {
  if (!beginEncounterStart({ phase: "ENCOUNTER_START", patientId, confirmationId, idempotencyKey })) throw startRecoveryError();
  try {
    const response = await apiRequest<{ data: { encounter: EncounterSummary } }>("/v1/encounters", {
      method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ patientId, confirmationId }),
    });
    const encounter = validStartedEncounter(response.data.encounter, patientId);
    finishEncounterStart(); return encounter;
  } catch (error) {
    if (definiteStartRejection(error)) finishEncounterStart(); else markEncounterStartUnknown();
    throw error;
  }
}
'''+s[b:]
s=s.replace('''): Promise<PatientCandidate> {
  const response''','''): Promise<PatientCandidate> {
  if (readPendingEncounterStart()) throw startRecoveryError();
  const response''',1)
p.write_text(s)
p=r/'apps/doctor-web/src/workspace/EncounterStartRecovery.tsx';p.write_text('''import { useState, useSyncExternalStore } from "react";
import { Button } from "@ai-clinic/ui";
import { readPendingEncounterStart, subscribeEncounterStart } from "../api/encounter-start-recovery";
import { reconcilePendingEncounterStart, retryPendingEncounterStart } from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";
export function EncounterStartRecovery() {
  const pending = useSyncExternalStore(subscribeEncounterStart, readPendingEncounterStart);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<string>();
  async function recover(retry: boolean) {
    setWorking(true); setMessage(undefined);
    try {
      if (retry) { await retryPendingEncounterStart(); setMessage("原操作已恢复，请从今日接诊查看，或继续原患者确认。"); }
      else {
        const result = await reconcilePendingEncounterStart();
        setMessage(result.status === "SUCCEEDED" ? "原操作已核实并恢复，请从今日接诊查看，或继续原患者确认。" : "尚未发现原操作结果；可使用保留的原操作编号重试。");
      }
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setWorking(false); }
  }
  if (!pending && !message) return null;
  return <div className="development-gate" role="status">
    {pending && <><strong>接诊操作尚未完成核对</strong><span>操作编号：{pending.idempotencyKey}</span><span>已保留患者确认与原操作编号，请先核对原操作；暂不能另建接诊。</span>
      <Button disabled={working || pending.state === "IN_PROGRESS"} onClick={() => void recover(false)}>核对原操作</Button>
      {pending.state === "RETRY_ORIGINAL" && <Button disabled={working} onClick={() => void recover(true)}>按原编号重试</Button>}</>}
    {message && <span>{message}</span>}
  </div>;
}
''')
for rel in ['apps/doctor-web/src/pages/QuickVisit.tsx','apps/doctor-web/src/workspace/PatientDirectoryPage.tsx']:
 p=r/rel;s=p.read_text().replace('useRef, useState','useRef, useState, useSyncExternalStore');prefix='../workspace/' if '/pages/' in rel else './';s='import { EncounterStartRecovery } from "'+prefix+'EncounterStartRecovery";\nimport { readPendingEncounterStart, subscribeEncounterStart } from "../api/encounter-start-recovery";\n'+s
 # All mutation controls use existing disabled state; changing selected patient cannot bypass API gate.
 s=s.replace('  const [working, setWorking] = useState(false);','  const [working, setWorking] = useState(false);\n  const pendingStart = useSyncExternalStore(subscribeEncounterStart, readPendingEncounterStart);')
 s=s.replace('disabled={working}', 'disabled={working || Boolean(pendingStart)}').replace('disabled={!available || working', 'disabled={!available || Boolean(pendingStart) || working').replace('disabled={confirmedId === undefined || working}', 'disabled={confirmedId === undefined || working || Boolean(pendingStart)}').replace('disabled={!selected}', 'disabled={!selected || Boolean(pendingStart)}')
 if '/pages/' in rel:s=s.replace('<section className="quick-visit-dialog">','<section className="quick-visit-dialog">\n        <EncounterStartRecovery />')
 else:s=s.replace('  return (', '  return (',1);pos=s.index('      {error && (');s=s[:pos]+'      <EncounterStartRecovery />\n'+s[pos:]
 p.write_text(s)
