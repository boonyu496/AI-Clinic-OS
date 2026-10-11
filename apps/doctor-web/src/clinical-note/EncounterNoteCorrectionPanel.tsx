import { useEffect, useRef, useState } from "react";
import { Button } from "@ai-clinic/ui";
import {
  ClinicApiError,
  correctEncounterNote,
  getEncounterNoteDraft,
  getEncounterNoteRevisions,
  type EncounterNoteDraft,
  type NoteCorrectionInput,
} from "../api/clinic-api";

type PendingMarker = { key: string; expectedRevisionNo: number };
const storageKey = (id: string) => `ai-clinic-note-correction-operation:${id}`;

// Session-only operation metadata; never store clinical text or credentials.
function readMarker(id: string): PendingMarker | null {
  const raw = sessionStorage.getItem(storageKey(id));
  if (!raw) return null;
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object")
    throw new Error("补正操作状态无法核实。");
  const marker = value as PendingMarker;
  if (
    typeof marker.key !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      marker.key,
    ) ||
    !Number.isInteger(marker.expectedRevisionNo) ||
    marker.expectedRevisionNo < 0
  )
    throw new Error("补正操作状态无法核实。");
  return marker;
}

export function EncounterNoteCorrectionPanel({
  note,
  onCorrected,
}: {
  note: EncounterNoteDraft;
  onCorrected: (note: EncounterNoteDraft) => void;
}) {
  const [fields, setFields] = useState({
    subjective: note.subjective ?? "",
    objective: note.objective ?? "",
    assessment: note.assessment ?? "",
    plan: note.plan ?? "",
  });
  const [reasonCode, setReasonCode] =
    useState<NoteCorrectionInput["reasonCode"]>("SUPPLEMENTARY_INFO");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [success, setSuccess] = useState<string>();
  const [pending, setPending] = useState<PendingMarker | null>(null);
  const [reviewedNote, setReviewedNote] = useState<EncounterNoteDraft>();
  const [reviewAcknowledged, setReviewAcknowledged] = useState(false);
  const [recoveryBlocked, setRecoveryBlocked] = useState(false);
  const uncertain = useRef(false);
  const frozenOperation = useRef<
    | {
        marker: PendingMarker;
        input: NoteCorrectionInput;
      }
    | undefined
  >(undefined);
  const mounted = useRef(true);
  const flight = useRef(false);
  const appliedVersion = useRef(note.version);

  useEffect(() => {
    mounted.current = true;
    try {
      setPending(readMarker(note.encounterId));
    } catch {
      setRecoveryBlocked(true);
      setError("补正操作状态无法核实，暂不能提交新的补正。");
    }
    return () => {
      mounted.current = false;
    };
  }, [note.encounterId]);

  useEffect(() => {
    if (!pending && appliedVersion.current !== note.version) {
      appliedVersion.current = note.version;
      setFields({
        subjective: note.subjective ?? "",
        objective: note.objective ?? "",
        assessment: note.assessment ?? "",
        plan: note.plan ?? "",
      });
    }
  }, [
    note.version,
    note.subjective,
    note.objective,
    note.assessment,
    note.plan,
    pending,
  ]);

  async function submit() {
    if (flight.current || recoveryBlocked || note.formalState !== "confirmed")
      return;
    if (pending && !frozenOperation.current) return;
    const revision = note.confirmation?.currentRevisionNo;
    if (revision === undefined || !reason.trim()) return;
    if (!Object.values(fields).some((value) => value.trim())) return;
    flight.current = true;
    setBusy(true);
    setError(undefined);
    setSuccess(undefined);
    try {
      const operation = frozenOperation.current ?? {
        marker: { key: crypto.randomUUID(), expectedRevisionNo: revision },
        input: {
          ...Object.fromEntries(
            Object.entries(fields)
              .filter(([, v]) => v.trim())
              .map(([k, v]) => [k, v.trim()]),
          ),
          reasonCode,
          reasonDetail: reason.trim(),
          expectedRevisionNo: revision,
        } as NoteCorrectionInput,
      };
      sessionStorage.setItem(
        storageKey(note.encounterId),
        JSON.stringify(operation.marker),
      );
      frozenOperation.current = operation;
      setPending(operation.marker);
      const result = await correctEncounterNote(
        note.encounterId,
        operation.input,
        operation.marker.key,
      );
      if (result.patientId !== note.patientId)
        throw new Error("补正患者回执不匹配，结果待核实。");
      if (readMarker(note.encounterId)?.key === operation.marker.key)
        sessionStorage.removeItem(storageKey(note.encounterId));
      if (!mounted.current) return;
      frozenOperation.current = undefined;
      setPending(null);
      onCorrected(result);
      setReason("");
      setSuccess("补正已提交，原正式病历与前驱版本已保留。");
    } catch (requestError) {
      if (!mounted.current) return;
      // A definite rejection creates no new revision; an ambiguous failure retains the original key/payload.
      const definite =
        requestError instanceof ClinicApiError &&
        requestError.status !== undefined &&
        [400, 401, 403, 404, 409, 422].includes(requestError.status) &&
        requestError.code !== "CLINICAL_WRITE_OUTCOME_UNKNOWN";
      if (definite && !uncertain.current) {
        sessionStorage.removeItem(storageKey(note.encounterId));
        frozenOperation.current = undefined;
        setPending(null);
      }
      if (!definite || uncertain.current) uncertain.current = true;
      setError(
        definite && !uncertain.current
          ? requestError.message
          : "补正结果待核实。保留原操作编号，禁止提交新的补正；可按原操作重放核对或读取正式修订。",
      );
    } finally {
      flight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function readCurrentRevision() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setReviewAcknowledged(false);
    try {
      const [current, revisions] = await Promise.all([
        getEncounterNoteDraft(note.encounterId),
        getEncounterNoteRevisions(note.encounterId),
      ]);
      if (!mounted.current) return;
      if (
        current?.formalState !== "confirmed" ||
        current.encounterId !== note.encounterId ||
        current.patientId !== note.patientId ||
        !revisions.some(
          (revision) =>
            revision.revisionNo === current.confirmation?.currentRevisionNo &&
            revision.encounterId === current.encounterId &&
            revision.patientId === current.patientId &&
            revision.noteId === current.id,
        )
      )
        throw new Error(
          "当前正式修订不能核实，请保留原操作编号并联系授权人员处理。",
        );
      setReviewedNote(current);
      setError(undefined);
    } catch (requestError) {
      if (mounted.current)
        setError(
          requestError instanceof Error
            ? requestError.message
            : "读取正式修订失败。",
        );
    } finally {
      flight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <details className="v4-soap-secondary-details">
      <summary className="v4-soap-secondary-summary">补正本次正式病历</summary>
      <p>
        补正会新增正式修订并保留原稿。请医生核对全部正文、填写原因并明确提交；录音提炼不会自动回填。
      </p>
      <fieldset
        className="manual-note__form v4-soap-form"
        disabled={busy || recoveryBlocked || Boolean(pending)}
      >
        {(["subjective", "objective", "assessment", "plan"] as const).map(
          (field, index) => (
            <label className="v4-soap-field" key={field}>
              {
                ["补正主诉与现病史", "补正查体", "补正评估", "补正处置计划"][
                  index
                ]
              }
              <textarea
                rows={2}
                maxLength={8000}
                value={fields[field]}
                onChange={(event) =>
                  setFields((previous) => ({
                    ...previous,
                    [field]: event.target.value,
                  }))
                }
              />
            </label>
          ),
        )}
        <label className="v4-soap-field">
          补正类型
          <select
            value={reasonCode}
            onChange={(event) =>
              setReasonCode(
                event.target.value as NoteCorrectionInput["reasonCode"],
              )
            }
          >
            <option value="SUPPLEMENTARY_INFO">补充信息</option>
            <option value="CLINICAL_CORRECTION">临床更正</option>
            <option value="TYPO_FIX">文字更正</option>
          </select>
        </label>
        <label className="v4-soap-field">
          补正原因
          <textarea
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      </fieldset>
      {pending && (
        <p role="status">补正操作编号：{pending.key}。结果核实前禁止新操作。</p>
      )}
      <Button
        className="v4-btn-micro-save"
        type="button"
        disabled={
          busy ||
          recoveryBlocked ||
          Boolean(pending && !frozenOperation.current) ||
          !reason.trim() ||
          note.formalState !== "confirmed" ||
          note.confirmation?.currentRevisionNo === undefined
        }
        onClick={() => void submit()}
      >
        {pending ? "按原补正操作重放核对" : "医生确认并提交补正"}
      </Button>
      {pending && (
        <Button
          className="v4-btn-micro-save"
          type="button"
          disabled={busy}
          onClick={() => void readCurrentRevision()}
        >
          读取当前正式修订核对
        </Button>
      )}
      {reviewedNote && (
        <div>
          <p>
            当前正式修订：{reviewedNote.confirmation?.currentRevisionNo}
            。请核对上次补正是否已落入当前记录。
          </p>
          {(["subjective", "objective", "assessment", "plan"] as const).map(
            (field) => (
              <p key={field}>{reviewedNote[field]}</p>
            ),
          )}
          <label>
            <input
              type="checkbox"
              checked={reviewAcknowledged}
              onChange={(event) => setReviewAcknowledged(event.target.checked)}
            />
            我已人工核对上次操作结果与当前正式修订
          </label>
          <Button
            className="v4-btn-micro-save"
            type="button"
            disabled={!reviewAcknowledged || busy}
            onClick={() => {
              sessionStorage.removeItem(storageKey(note.encounterId));
              frozenOperation.current = undefined;
              setPending(null);
              setReviewedNote(undefined);
              onCorrected(reviewedNote);
            }}
          >
            完成人工核对并回到正式病历
          </Button>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="note-saved" role="status">
          {success}
        </p>
      )}
    </details>
  );
}
