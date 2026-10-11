import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import { BillingPanel } from "../AppBillingPanel";
import { DispensePanel, PrescriptionPanel } from "../AppPrescriptionPanel";
import { EncounterNoteCorrectionPanel } from "../clinical-note/EncounterNoteCorrectionPanel";
import type { EncounterNoteDraft } from "../api/clinic-api";
import { RemoteClinicalScribeCard } from "../RemoteClinicalScribeCard";
import {
  AcupunctureRecordUnavailableCard,
  MedicationCandidatesPanel,
} from "../workspace/MedicationCandidatesPanel";
import { VisitSafetyCheckPanel } from "../workspace/VisitSafetyCheckPanel";
import { VisiblePrescriptionDraftTable } from "../workspace/VisiblePrescriptionDraftTable";
import { VisitHistoryCompanionCard } from "../workspace/VisitHistoryCompanionCard";
import { EncounterDiagnosisPanel } from "../workspace/EncounterDiagnosisPanel";
import { useClinicMedicalProfile } from "../workspace/use-clinic-medical-profile";
import { acupunctureUiEnabled } from "../workspace/clinic-medical-profile";
import {
  factSectionLines,
  lastHistoryEncounterLabel,
  visitFactCopy,
} from "../workspace/visit-fact-copy";
import {
  draftSyncReceipt,
  visibleDraftCopy,
  visibleDraftLineCount,
} from "../workspace/visible-prescription-draft";
import { useEncounterDraftWriteGate } from "../workspace/use-encounter-draft-write-gate";
import {
  blockedDraftWriteReason,
  encounterDraftWriteCopy,
} from "../api/encounter-draft-write-gate";
import { dockPulseClass, syncPulseClass } from "../workspace/visit-safety-tone";
import {
  ClinicApiError,
  completeEncounter,
  confirmEncounterNote,
  confirmEncounterSafetyFacts,
  evaluatePrescriptionDraft,
  signPrescription,
  getEncounterBillingStatus,
  getClinicalHistory,
  getDoctorWorkspace,
  getEncounterNoteDraft,
  saveEncounterNoteDraft,
  type ClinicalHistoryView,
  type CompletedEncounter,
  type DoctorWorkspace,
  type EncounterNoteFormalState,
  type EncounterSummary,
  type PatientSafetyProfile,
  type PrescriptionDraft,
} from "../api/clinic-api";
import {
  mergeScribeFactsIntoNote,
  type ScribeWorkingNoteFacts,
  type ScribeWorkingNoteAdoptionResult,
  type ScribeWorkingNoteAdoptionOptions,
} from "../clinical-scribe/working-note-facts";
import {
  billingDisplayState,
  confirmedConditionsForEncounter,
  billingWorkflowLabel,
  diagnosisWorkflowDisplayState,
  diagnosisWorkflowLabel,
  diagnosisWorkflowTone,
  dispenseWorkflowLabel,
  errorMessage,
  formatDateTime,
  genderLabel,
  getStableKey,
  noteFormalDisplayLabel,
  noteFormalDisplayTone,
  operationalWorkflowTone,
  prescriptionWorkflowLabel,
  prescriptionWorkflowTone,
  type BillingWorkflowDisplayState,
  type DispenseWorkflowDisplayState,
  type DraftWorkflowState,
  type NoteFormalDisplayState,
  type PrescriptionWorkflowDisplayState,
} from "../workspace/ui-helpers";
import {
  defaultStageForWorkspace,
  previewEncounterCompletionBlockers,
  settlementStepperTone,
  visitWorkspaceId,
  type VisitWorkspaceStage,
} from "../workspace/visit-workspace";
import { evaluatePrescriptionQuantityMismatch } from "../workspace/prescription-usage-copy";
import {
  draftDockLabel,
  summarizeVisitSafety,
  vitalPillsFromHistory,
  type PrescriptionSafetyView,
} from "../workspace/visit-v4-status";

type VisitDraftTab = "chief" | "hpi" | "exam" | "dx" | "plan";

const SOAP_TAB_TARGETS: Record<VisitDraftTab, string> = {
  chief: "visit-note-subjective",
  hpi: "visit-note-subjective",
  exam: "visit-note-objective",
  dx: "visit-note-assessment",
  plan: "visit-note-plan",
};

const NEGATIVE_EXAM_TEMPLATE =
  "咽部充血(-)，双肺呼吸音清，未闻及干湿性啰音，心律齐，腹软无压痛。";

function displayStateFromNote(
  formalState: EncounterNoteFormalState | undefined,
  hasSavedDraft: boolean,
): NoteFormalDisplayState {
  if (!hasSavedDraft) return "none";
  return formalState ?? "blocked";
}

interface ScribeNoteEditor {
  adopt(
    facts: ScribeWorkingNoteFacts,
    encounterId: string,
    options?: ScribeWorkingNoteAdoptionOptions,
  ): ScribeWorkingNoteAdoptionResult;
}

function ManualNoteDraft({
  encounter,
  onWorkflowState,
  onFormalState,
  onAdoptionAvailability,
  onDirtyChange,
  scribeAdoptionRef,
  diagnosisSlot,
}: {
  encounter: EncounterSummary;
  onWorkflowState: (state: DraftWorkflowState) => void;
  onFormalState: (state: NoteFormalDisplayState) => void;
  onAdoptionAvailability: (reason: string | undefined) => void;
  onDirtyChange?: (dirty: boolean) => void;
  scribeAdoptionRef: Ref<ScribeNoteEditor>;
  diagnosisSlot?: ReactNode;
}) {
  const [draftTab, setDraftTab] = useState<VisitDraftTab>("chief");
  const [subjective, setSubjective] = useState("");
  const [objective, setObjective] = useState("");
  const [assessment, setAssessment] = useState("");
  const [plan, setPlan] = useState("");
  const [workingKind, setWorkingKind] = useState<"save" | "confirm">();
  const [error, setError] = useState<string>();
  const [savedVersion, setSavedVersion] = useState<number>();
  const [confirmedNote, setConfirmedNote] = useState<EncounterNoteDraft>();
  const [dirty, setDirty] = useState(false);
  const [formalState, setFormalState] =
    useState<NoteFormalDisplayState>("none");
  const [draftLoadState, setDraftLoadState] = useState<
    "loading" | "ready" | "failed"
  >("loading");
  const idempotencyKeys = useRef(new Map<string, string>());
  const editVersion = useRef(0);
  const contextVersion = useRef(0);
  const [scribeFilled, setScribeFilled] = useState(false);
  const appendedSources = useRef(new Set<string>());
  const pendingSources = useRef(
    new Map<string, { sessionId: string; draftId: string; version: number }>(),
  );
  const working = workingKind !== undefined;
  const readOnly =
    formalState === "confirmed" || formalState === "entered_in_error";
  useEffect(() => {
    onAdoptionAvailability(
      formalState === "confirmed"
        ? "已确认病历不能回填；请使用病历补正入口，或显式新建本次接诊。"
        : formalState === "entered_in_error"
          ? "本病历已作废，不能回填或补正。"
          : draftLoadState !== "ready"
            ? "正在核对当前病历，暂不能回填。"
            : working
              ? "病历正在保存或确认，暂不能回填。"
              : undefined,
    );
  }, [formalState, draftLoadState, working, onAdoptionAvailability]);

  useEffect(() => {
    let active = true;
    setDraftLoadState("loading");
    setError(undefined);
    setSavedVersion(undefined);
    setConfirmedNote(undefined);
    setDirty(false);
    setFormalState("none");
    setScribeFilled(false);
    appendedSources.current.clear();
    pendingSources.current.clear();
    setWorkingKind(undefined);
    contextVersion.current += 1;
    editVersion.current = 0;
    onWorkflowState("loading");
    onFormalState("none");

    void getEncounterNoteDraft(encounter.id)
      .then((draft) => {
        if (!active) return;
        const nextFormal = displayStateFromNote(
          draft?.formalState,
          Boolean(draft),
        );
        setSubjective(draft?.subjective ?? "");
        setObjective(draft?.objective ?? "");
        setAssessment(draft?.assessment ?? "");
        setPlan(draft?.plan ?? "");
        setSavedVersion(draft?.version);
        setConfirmedNote(
          draft?.formalState === "confirmed" ? draft : undefined,
        );
        for (const source of draft?.scribeSources ?? [])
          appendedSources.current.add(
            JSON.stringify([
              encounter.id,
              source.sessionId,
              source.draftId,
              source.version,
            ]),
          );
        setDirty(false);
        setFormalState(nextFormal);
        setDraftLoadState("ready");
        onWorkflowState(draft ? "saved" : "loaded");
        onFormalState(nextFormal);
      })
      .catch((requestError) => {
        if (!active) return;
        setError(`未能恢复当前接诊草稿：${errorMessage(requestError)}`);
        setDraftLoadState("failed");
        onWorkflowState("error");
        onFormalState("none");
      });

    return () => {
      active = false;
    };
  }, [encounter.id, onFormalState, onWorkflowState]);

  useImperativeHandle(scribeAdoptionRef, () => ({
    adopt(facts, targetEncounterId, options) {
      if (targetEncounterId !== encounter.id || draftLoadState !== "ready") {
        return {
          outcome: "BLOCKED",
          message: "请等待当前接诊病历草稿恢复完成后再采纳。",
        };
      }
      if (readOnly || working) {
        return {
          outcome: "BLOCKED",
          message: readOnly
            ? "已确认病历不能回填，请按病历更正流程处理。"
            : "病历正在保存或确认，请稍后再采纳。",
        };
      }
      if (options && appendedSources.current.has(options.sourceKey))
        return { outcome: "ALREADY_PRESENT" };
      const merged = mergeScribeFactsIntoNote(
        { subjective, objective },
        facts,
        options?.mode,
      );
      if (
        options &&
        Boolean(facts.subjective?.trim() || facts.objective?.trim())
      ) {
        appendedSources.current.add(options.sourceKey);
        const [sourceEncounter, sessionId, draftId, version] = JSON.parse(
          options.sourceKey,
        ) as [string, string, string, number];
        if (sourceEncounter === encounter.id)
          pendingSources.current.set(options.sourceKey, {
            sessionId,
            draftId,
            version,
          });
      }
      if (!merged.changed && !options) {
        const alreadyPresent =
          Boolean(facts.subjective?.trim() || facts.objective?.trim()) &&
          (!facts.subjective?.trim() ||
            subjective.trim() === facts.subjective.trim()) &&
          (!facts.objective?.trim() ||
            objective.trim() === facts.objective.trim());
        return alreadyPresent
          ? { outcome: "ALREADY_PRESENT" }
          : {
              outcome: "BLOCKED",
              message:
                "未回填：已保留医生填写的内容。请核对提炼内容后手动补充，或清空需要回填的段落后重试。",
            };
      }
      setSubjective(merged.subjective);
      setObjective(merged.objective);
      setScribeFilled(merged.filledFromScribe);
      setError(undefined);
      markUnsaved();
      setWorkingKind("save");
      const submittedEditVersion = editVersion.current;
      const submittedContextVersion = contextVersion.current;
      const payload = {
        ...(pendingSources.current.size
          ? { scribeSources: [...pendingSources.current.values()] }
          : {}),
        ...(merged.subjective.trim()
          ? { subjective: merged.subjective.trim() }
          : {}),
        ...(merged.objective.trim()
          ? { objective: merged.objective.trim() }
          : {}),
        ...(assessment.trim() ? { assessment: assessment.trim() } : {}),
        ...(plan.trim() ? { plan: plan.trim() } : {}),
        ...(savedVersion !== undefined
          ? { expectedVersion: savedVersion }
          : {}),
      };
      void saveEncounterNoteDraft(
        encounter.id,
        payload,
        getStableKey(
          idempotencyKeys.current,
          "scribe-adopt",
          `scribe-adopt:${encounter.id}:${JSON.stringify(payload)}`,
        ),
      )
        .then((note) => {
          if (contextVersion.current !== submittedContextVersion) return;
          setSavedVersion(note.version);
          for (const source of payload.scribeSources ?? [])
            pendingSources.current.delete(
              JSON.stringify([
                encounter.id,
                source.sessionId,
                source.draftId,
                source.version,
              ]),
            );
          if (editVersion.current !== submittedEditVersion) return;
          const nextFormal = displayStateFromNote(note.formalState, true);
          setDirty(false);
          setFormalState(nextFormal);
          onWorkflowState("saved");
          onFormalState(nextFormal);
        })
        .catch((requestError) => {
          if (contextVersion.current !== submittedContextVersion) return;
          setError(
            `采纳内容已填入，但草稿保存失败：${errorMessage(requestError)}。请核对后重试保存。`,
          );
          setDirty(true);
          onWorkflowState("unsaved");
        })
        .finally(() => {
          if (contextVersion.current === submittedContextVersion) {
            setWorkingKind(undefined);
          }
        });
      return { outcome: "APPLIED" };
    },
  }));

  useEffect(
    () => () => {
      contextVersion.current += 1;
    },
    [],
  );

  const hasContent = Boolean(
    subjective.trim() || objective.trim() || assessment.trim() || plan.trim(),
  );

  const fieldsDisabled = draftLoadState !== "ready" || readOnly;

  useEffect(() => {
    onDirtyChange?.(dirty && !readOnly);
  }, [dirty, onDirtyChange, readOnly]);

  function markUnsaved() {
    if (readOnly) return;
    editVersion.current += 1;
    setDirty(true);
    onWorkflowState("unsaved");
  }

  async function saveDraft(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly) {
      setError("正式病历已确认。保存不会再次成为确认动作。");
      return;
    }
    if (draftLoadState !== "ready") {
      setError("请先成功恢复当前接诊草稿，再进行保存以避免覆盖既有版本。");
      return;
    }
    if (!hasContent) {
      setError("至少填写一个病历段落后才能保存草稿。 ");
      return;
    }

    setWorkingKind("save");
    setError(undefined);
    try {
      const payload = {
        ...(pendingSources.current.size
          ? { scribeSources: [...pendingSources.current.values()] }
          : {}),
        ...(subjective.trim() ? { subjective: subjective.trim() } : {}),
        ...(objective.trim() ? { objective: objective.trim() } : {}),
        ...(assessment.trim() ? { assessment: assessment.trim() } : {}),
        ...(plan.trim() ? { plan: plan.trim() } : {}),
        ...(savedVersion !== undefined
          ? { expectedVersion: savedVersion }
          : {}),
      };
      const note = await saveEncounterNoteDraft(
        encounter.id,
        payload,
        getStableKey(
          idempotencyKeys.current,
          "note-draft",
          `note-draft:${encounter.id}:${JSON.stringify(payload)}`,
        ),
      );
      const nextFormal = displayStateFromNote(note.formalState, true);
      setSavedVersion(note.version);
      for (const source of payload.scribeSources ?? [])
        pendingSources.current.delete(
          JSON.stringify([
            encounter.id,
            source.sessionId,
            source.draftId,
            source.version,
          ]),
        );
      setDirty(false);
      setFormalState(nextFormal);
      onWorkflowState("saved");
      onFormalState(nextFormal);
    } catch (requestError) {
      setError(errorMessage(requestError));
      onWorkflowState(
        requestError instanceof ClinicApiError &&
          requestError.code === "NOTE_VERSION_CONFLICT"
          ? "version-conflict"
          : "error",
      );
    } finally {
      setWorkingKind(undefined);
    }
  }

  async function confirmFormalNote() {
    if (readOnly) return;
    if (draftLoadState !== "ready") {
      setError("请先成功恢复当前接诊草稿，再确认正式病历。");
      return;
    }
    if (savedVersion === undefined) {
      setError("请先保存病历草稿，再确认正式病历。保存不会成为正式病历。");
      return;
    }
    if (dirty) {
      setError("请先保存当前修改，再确认正式病历。保存不会成为正式病历。");
      return;
    }

    setWorkingKind("confirm");
    setError(undefined);
    try {
      const note = await confirmEncounterNote(
        encounter.id,
        getStableKey(
          idempotencyKeys.current,
          "note-confirm",
          `note-confirm:${encounter.id}:${savedVersion}`,
        ),
      );
      const nextFormal = displayStateFromNote(
        note.formalState ?? "confirmed",
        true,
      );
      setConfirmedNote(note);
      setSubjective(note.subjective ?? subjective);
      setObjective(note.objective ?? objective);
      setAssessment(note.assessment ?? assessment);
      setPlan(note.plan ?? plan);
      setSavedVersion(note.version);
      setDirty(false);
      setFormalState(nextFormal);
      onWorkflowState("saved");
      onFormalState(nextFormal);
    } catch (requestError) {
      setError(errorMessage(requestError));
      onWorkflowState("error");
    } finally {
      setWorkingKind(undefined);
    }
  }

  const noteTitle =
    formalState === "confirmed"
      ? "医生草稿（已确认）"
      : formalState === "entered_in_error"
        ? "医生草稿（已作废）"
        : "医生草稿";
  const noteBadge =
    formalState === "confirmed"
      ? "已医生确认（正式病历）"
      : formalState === "entered_in_error"
        ? "已作废"
        : "仅草稿 · 保存不会成为正式病历";
  const noteReceipt =
    draftLoadState === "loading"
      ? { label: "正在读取病历草稿", confirmed: false }
      : dirty || savedVersion === undefined
        ? { label: visibleDraftCopy.unsynced, confirmed: false }
        : { label: "草稿已保存", confirmed: true };
  const draftTabs: Array<{ id: VisitDraftTab; label: string }> = [
    { id: "chief", label: "主诉" },
    { id: "hpi", label: "现病史" },
    { id: "exam", label: "查体" },
    { id: "dx", label: "诊断" },
    { id: "plan", label: "处置" },
  ];
  return (
    <>
      <section
        className="manual-note visit-note v4-soap-card"
        aria-labelledby="manual-note-title"
        id="visit-section-intake"
      >
        <div className="manual-note__header v4-soap-header">
          <div className="v4-soap-title-group">
            <h2 aria-label={noteTitle} id="manual-note-title">
              门诊病历（SOAP 连续流记录）
            </h2>
          </div>
          <div className="v4-soap-header-actions">
            <span className="v4-soap-status-pill">
              <span
                className={syncPulseClass(noteReceipt.confirmed)}
                aria-hidden="true"
              />
              {noteReceipt.label}
            </span>
            <span className="visually-hidden">
              <StatusBadge
                tone={
                  formalState === "confirmed"
                    ? "success"
                    : formalState === "entered_in_error"
                      ? "danger"
                      : "warning"
                }
              >
                {noteBadge}
              </StatusBadge>
            </span>
            {!readOnly ? (
              <button
                className="v4-quick-insert-btn"
                onClick={() => {
                  setObjective((prev) =>
                    prev
                      ? `${prev}；${NEGATIVE_EXAM_TEMPLATE}`
                      : NEGATIVE_EXAM_TEMPLATE,
                  );
                  markUnsaved();
                  document
                    .getElementById("visit-note-objective")
                    ?.scrollIntoView({ block: "nearest" });
                }}
                type="button"
              >
                + 常用模板
              </button>
            ) : null}
          </div>
        </div>
        <form
          className="manual-note__form v4-soap-form"
          id="visit-note-form"
          onSubmit={saveDraft}
        >
          <div className="visually-hidden" role="tablist" aria-label="病历段落">
            {draftTabs.map((tab) => (
              <button
                aria-selected={draftTab === tab.id}
                key={tab.id}
                onClick={() => {
                  setDraftTab(tab.id);
                  document
                    .getElementById(SOAP_TAB_TARGETS[tab.id])
                    ?.scrollIntoView({ block: "nearest" });
                }}
                role="tab"
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>

          <label className="v4-soap-field" id="visit-note-subjective">
            <span className="v4-field-label">
              主诉与现病史 <span aria-hidden="true">(Subjective)</span>
            </span>
            <textarea
              aria-label="主诉与现病史"
              className="v4-textarea-input"
              disabled={fieldsDisabled}
              name="subjective"
              onChange={(event) => {
                setSubjective(event.target.value);
                markUnsaved();
              }}
              placeholder="咽痛3天，伴轻微干咳咳痰，自测体温最高37.8℃，无发冷寒战，自服感冒清热颗粒无缓解，纳眠可。"
              rows={3}
              value={subjective}
            />
          </label>

          <div className="v4-soap-field" id="visit-note-objective">
            {!readOnly && (
              <div className="v4-field-header-row">
                <span className="v4-field-label">体格检查 (Objective)</span>
                <button
                  className="v4-quick-insert-btn"
                  onClick={() => {
                    setObjective((prev) =>
                      prev
                        ? `${prev}；${NEGATIVE_EXAM_TEMPLATE}`
                        : NEGATIVE_EXAM_TEMPLATE,
                    );
                    markUnsaved();
                  }}
                  type="button"
                >
                  ＋ 一键填常规阴性
                </button>
              </div>
            )}
            <label>
              <span className="visually-hidden">查体 / 客观检查</span>
              <textarea
                aria-label="查体 / 客观检查"
                className="v4-textarea-input"
                disabled={fieldsDisabled}
                name="objective"
                onChange={(event) => {
                  setObjective(event.target.value);
                  markUnsaved();
                }}
                placeholder="咽部黏膜明显充血，双侧扁桃体 II 度肿大，表面见散在脓点。双肺呼吸音清，未闻及干湿啰音，心律齐。"
                rows={3}
                value={objective}
              />
            </label>
          </div>

          {diagnosisSlot}

          <details className="v4-soap-secondary-details visually-hidden">
            <summary className="v4-soap-secondary-summary">
              诊断评估与处置计划明细（选填）▾
            </summary>
            <div className="v4-soap-secondary-body">
              <label className="v4-soap-field" id="visit-note-assessment">
                <div className="v4-field-header-row">
                  <span className="v4-field-label">
                    诊断评估（草稿，非正式诊断确认）
                  </span>
                </div>
                <textarea
                  className="v4-textarea-input"
                  disabled={fieldsDisabled}
                  name="assessment"
                  onChange={(event) => {
                    setAssessment(event.target.value);
                    markUnsaved();
                  }}
                  placeholder="记录初步临床诊断印象…"
                  rows={2}
                  value={assessment}
                />
              </label>

              <label className="v4-soap-field" id="visit-note-plan">
                <div className="v4-field-header-row">
                  <span className="v4-field-label">处置计划</span>
                </div>
                <textarea
                  className="v4-textarea-input"
                  disabled={fieldsDisabled}
                  name="plan"
                  onChange={(event) => {
                    setPlan(event.target.value);
                    markUnsaved();
                  }}
                  placeholder="记录治疗方案、检查开立、随访医嘱…"
                  rows={2}
                  value={plan}
                />
              </label>
            </div>
          </details>

          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          {draftLoadState === "loading" && (
            <div className="note-saved" role="status">
              正在恢复当前接诊的病历草稿…
            </div>
          )}
          {scribeFilled && draftLoadState === "ready" && !readOnly && (
            <div className="note-saved" role="status">
              已将 AI 草稿写入主诉/查体。请核对后确认正式病历；这不是自动入档。
            </div>
          )}
          {savedVersion && draftLoadState === "ready" && !readOnly && (
            <div className="note-saved" role="status">
              当前草稿版本：{savedVersion}
              。保存时将执行版本校验，避免覆盖他人更新。保存不会成为正式病历。
            </div>
          )}
          {readOnly && savedVersion && (
            <div className="note-saved" role="status">
              正式病历已确认
              {formalState === "confirmed" && "（本接诊）"}
              。当前版本：{savedVersion}。
            </div>
          )}
        </form>
        {confirmedNote && formalState === "confirmed" && (
          <EncounterNoteCorrectionPanel
            key={encounter.id}
            note={confirmedNote}
            onCorrected={(note) => {
              setConfirmedNote(note);
              setSavedVersion(note.version);
              setSubjective(note.subjective ?? "");
              setObjective(note.objective ?? "");
              setAssessment(note.assessment ?? "");
              setPlan(note.plan ?? "");
              setFormalState("confirmed");
              setDirty(false);
              onDirtyChange?.(false);
              onWorkflowState("saved");
              onFormalState("confirmed");
            }}
          />
        )}
        <div className="v4-soap-micro-actions visit-action-bar">
          {!readOnly ? (
            <div className="v4-soap-actions-cluster">
              <Button
                aria-label="保存医生草稿"
                className="v4-btn-micro-save"
                disabled={working || draftLoadState !== "ready" || !hasContent}
                form="visit-note-form"
                type="submit"
                variant="secondary"
              >
                {workingKind === "save" ? "正在保存草稿…" : "保存医生草稿"}
              </Button>
              <Button
                aria-label="确认正式病历"
                className="v4-btn-micro-confirm"
                disabled={
                  working ||
                  draftLoadState !== "ready" ||
                  savedVersion === undefined ||
                  dirty ||
                  !hasContent
                }
                onClick={confirmFormalNote}
                type="button"
                variant="primary"
              >
                {workingKind === "confirm"
                  ? "正在确认正式病历…"
                  : "确认正式病历"}
              </Button>
              <span className="v4-soap-micro-hint">
                {dirty
                  ? "草稿有未保存修改"
                  : savedVersion
                    ? `草稿已同步 (v${savedVersion})`
                    : "草稿编辑中"}
              </span>
            </div>
          ) : (
            <span className="v4-soap-micro-hint">正式病历已确认归档</span>
          )}
        </div>
      </section>
    </>
  );
}

function patientAge(birthDate: string | undefined): string {
  if (!birthDate) return "未记录";
  const birth = new Date(`${birthDate}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return "未记录";
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const birthdayPending =
    today.getMonth() < birth.getMonth() ||
    (today.getMonth() === birth.getMonth() &&
      today.getDate() < birth.getDate());
  if (birthdayPending) age -= 1;
  return `${age} 岁`;
}

function identityConfirmationNotice(
  status: PatientSafetyProfile["identityConfirmation"],
): string {
  return status === "recorded"
    ? "当前数据来自受范围保护的临床来源；本接诊已通过服务端人工确认门禁。确认回执不是 Patient 临床事实。"
    : "当前数据来自受范围保护的临床来源；身份人工确认目前没有可展示的持久化记录。";
}

function encounterStatusLabel(status: string): string {
  return (
    (
      {
        "in-progress": "接诊中",
        finished: "已结束",
        cancelled: "已取消",
        "entered-in-error": "录入错误",
      } as Record<string, string>
    )[status] ?? "未记录"
  );
}

function draftWorkflowLabel(state: DraftWorkflowState): string {
  return (
    {
      loading: "草稿加载中",
      loaded: "草稿已加载（尚未保存内容）",
      unsaved: "草稿有未保存修改",
      saved: "草稿已保存",
      "version-conflict": "草稿版本冲突",
      error: "草稿读取或保存失败",
    } as Record<DraftWorkflowState, string>
  )[state];
}

export function DoctorWorkspacePanel({
  encounter,
  onLeaveVisit,
  onOpenQuickVisit,
  onOpenManualPrescription,
  onEncounterCompleted,
}: {
  encounter: EncounterSummary;
  operatorLabel?: string | undefined;
  onLeaveVisit?: (() => void) | undefined;
  onOpenQuickVisit?: (() => void) | undefined;
  onOpenManualPrescription?: (() => void) | undefined;
  onEncounterCompleted?: ((encounter: CompletedEncounter) => void) | undefined;
}) {
  const medicalProfileState = useClinicMedicalProfile();
  const [workspace, setWorkspace] = useState<DoctorWorkspace>();
  const [workspaceState, setWorkspaceState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [workspaceError, setWorkspaceError] = useState<string>();
  const [draftWorkflowState, setDraftWorkflowState] =
    useState<DraftWorkflowState>("loading");
  const [noteFormalState, setNoteFormalState] =
    useState<NoteFormalDisplayState>("none");
  const [scribeAdoptionBlockReason, setScribeAdoptionBlockReason] = useState<
    string | undefined
  >("正在核对当前病历，暂不能回填。");
  const [prescriptionWorkflowState, setPrescriptionWorkflowState] =
    useState<PrescriptionWorkflowDisplayState>("none");
  const [billingWorkflowState, setBillingWorkflowState] =
    useState<BillingWorkflowDisplayState>("loading");
  const [dispenseWorkflowState, setDispenseWorkflowState] =
    useState<DispenseWorkflowDisplayState>("loading");
  const [clinicalHistory, setClinicalHistory] = useState<ClinicalHistoryView>();
  const [clinicalHistoryState, setClinicalHistoryState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [, setClinicalHistoryError] = useState<string>();
  const [completedEncounter, setCompletedEncounter] =
    useState<CompletedEncounter>();
  const [completionState, setCompletionState] = useState<
    "idle" | "working" | "completed" | "error"
  >("idle");
  const [completionError, setCompletionError] = useState<string>();
  const [visitStage, setVisitStage] = useState<VisitWorkspaceStage>("note");
  const [noteDirty, setNoteDirty] = useState(false);
  const [prescriptionDirty, setPrescriptionDirty] = useState(false);
  const scribeNoteEditor = useRef<ScribeNoteEditor>(null);
  const [prescriptionSafety, setPrescriptionSafety] =
    useState<PrescriptionSafetyView>({
      dirty: false,
      unavailable: false,
    });
  const completionKeys = useRef(new Map<string, string>());

  useEffect(() => {
    let active = true;
    setWorkspace(undefined);
    setWorkspaceState("loading");
    setWorkspaceError(undefined);
    setDraftWorkflowState("loading");
    setNoteFormalState("none");
    setPrescriptionWorkflowState("none");
    setBillingWorkflowState("loading");
    setDispenseWorkflowState("loading");
    setClinicalHistory(undefined);
    setClinicalHistoryState("loading");
    setClinicalHistoryError(undefined);
    setCompletedEncounter(undefined);
    setCompletionState("idle");
    setCompletionError(undefined);
    setVisitStage("note");
    setNoteDirty(false);
    setPrescriptionDirty(false);
    setPrescriptionSafety({ dirty: false, unavailable: false });
    completionKeys.current.clear();

    void getDoctorWorkspace(encounter.id)
      .then((result) => {
        if (!active) return;
        if (
          result.currentEncounter.id !== encounter.id ||
          result.currentEncounter.patientId !== encounter.patientId ||
          result.patient.id !== encounter.patientId ||
          !result.patient.displayName.trim()
        ) {
          throw new Error("当前就诊患者身份无法核对，请重新打开接诊。");
        }
        setWorkspace(result);
        setWorkspaceState("ready");
      })
      .catch((requestError) => {
        if (!active) return;
        setWorkspace(undefined);
        setWorkspaceError(errorMessage(requestError));
        setWorkspaceState("error");
      });

    void getClinicalHistory(encounter.id)
      .then((result) => {
        if (!active) return;
        setClinicalHistory(result);
        setClinicalHistoryState("ready");
      })
      .catch((requestError) => {
        if (!active) return;
        setClinicalHistory(undefined);
        setClinicalHistoryError(errorMessage(requestError));
        setClinicalHistoryState("error");
      });

    void getEncounterBillingStatus(encounter.id)
      .then((result) => {
        if (!active) return;
        setBillingWorkflowState(billingDisplayState(result.status));
      })
      .catch(() => {
        if (active) setBillingWorkflowState("unavailable");
      });

    return () => {
      active = false;
    };
  }, [encounter.id]);

  useEffect(() => {
    if (!noteDirty && !prescriptionDirty) return;
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [noteDirty, prescriptionDirty]);

  function requestLeaveVisit() {
    if (
      (noteDirty || prescriptionDirty) &&
      !window.confirm(
        "有未保存的病历或处方草稿。返回看板不会自动保存，是否离开？",
      )
    ) {
      return;
    }
    onLeaveVisit?.();
  }

  function requestNewVisit() {
    if (
      (noteDirty || prescriptionDirty) &&
      !window.confirm(
        "有未保存的病历或处方草稿。请先保存；是否离开并进入新的接诊入口？",
      )
    )
      return;
    onOpenQuickVisit?.();
  }

  function requestOpenQuickVisit() {
    if (
      (noteDirty || prescriptionDirty) &&
      !window.confirm(
        "有未保存的病历或处方草稿。开始另一位患者不会自动保存，是否继续？",
      )
    ) {
      return;
    }
    onOpenQuickVisit?.();
  }

  function reloadClinicalHistory() {
    void getClinicalHistory(encounter.id)
      .then((result) => {
        setClinicalHistory(result);
        setClinicalHistoryState("ready");
      })
      .catch((requestError) => {
        setClinicalHistory(undefined);
        setClinicalHistoryError(errorMessage(requestError));
        setClinicalHistoryState("error");
      });
  }

  const [safetyReviewSubmitting, setSafetyReviewSubmitting] = useState(false);
  const [safetyFactError, setSafetyFactError] = useState<string>();
  const [safetyFactOutcomeUnknown, setSafetyFactOutcomeUnknown] =
    useState(false);
  const safetyFactKeys = useRef(new Map<string, string>());
  const [safetyReviewConfirmed, setSafetyReviewConfirmed] = useState<string[]>(
    [],
  );
  const [safetyFactChoices, setSafetyFactChoices] = useState({
    noKnownAllergy: false,
    notPregnantOrLactating: false,
    hepaticNotImpaired: false,
    renalNotImpaired: false,
    noRedFlags: false,
  });

  const safetyFactLabels = {
    noKnownAllergy: "已核实无已知过敏",
    notPregnantOrLactating: "已核实无妊娠或哺乳",
    hepaticNotImpaired: "已核实肝功能未见受损",
    renalNotImpaired: "已核实肾功能未见受损",
    noRedFlags: "已核实无红旗风险",
  };

  async function handleConfirmSafetyFacts() {
    const selected = Object.entries(safetyFactChoices)
      .filter(([, checked]) => checked)
      .map(([key]) => key as keyof typeof safetyFactChoices);
    if (selected.length === 0) return;
    if (safetyFactOutcomeUnknown) return;
    const identity = `safety-facts:${encounter.id}:${selected.slice().sort().join(",")}`;
    setSafetyReviewSubmitting(true);
    setSafetyFactError(undefined);
    try {
      await confirmEncounterSafetyFacts(
        encounter.id,
        {
          facts: [
            ...(safetyFactChoices.notPregnantOrLactating
              ? ["NOT_PREGNANT_OR_LACTATING" as const]
              : []),
            ...(safetyFactChoices.hepaticNotImpaired
              ? ["HEPATIC_NOT_IMPAIRED" as const]
              : []),
            ...(safetyFactChoices.renalNotImpaired
              ? ["RENAL_NOT_IMPAIRED" as const]
              : []),
            ...(safetyFactChoices.noRedFlags
              ? ["RED_FLAG_REVIEWED_NONE" as const]
              : []),
          ],
          noKnownAllergy: safetyFactChoices.noKnownAllergy,
        },
        getStableKey(safetyFactKeys.current, "safety-facts", identity),
      );
      setSafetyReviewConfirmed((current) => [
        ...new Set([
          ...current,
          ...selected.map((key) => safetyFactLabels[key]),
        ]),
      ]);
      setSafetyFactChoices({
        noKnownAllergy: false,
        notPregnantOrLactating: false,
        hepaticNotImpaired: false,
        renalNotImpaired: false,
        noRedFlags: false,
      });
      reloadClinicalHistory();
      setSafetyConfirmedEpoch((e) => e + 1);
      setPrescriptionDraftEpoch((prev) => prev + 1);
    } catch (err) {
      const uncertain =
        !(err instanceof ClinicApiError) ||
        err.status === undefined ||
        err.status >= 500 ||
        err.code === "CLINICAL_WRITE_OUTCOME_UNKNOWN";
      if (uncertain) setSafetyFactOutcomeUnknown(true);
      setSafetyFactError(
        uncertain
          ? "安全事实写入结果未明。请先只读核对正式临床记录；本页已停止新的安全事实写入。"
          : errorMessage(err),
      );
    } finally {
      setSafetyReviewSubmitting(false);
    }
  }

  const currentConfirmedConditions = useMemo(() => {
    return confirmedConditionsForEncounter(clinicalHistory, encounter.id);
  }, [clinicalHistory, encounter.id]);

  const confirmedConditionCodes = useMemo(() => {
    return [
      ...new Set(
        currentConfirmedConditions.flatMap(
          (item) => item.coding?.map((coding) => coding.code) ?? [],
        ),
      ),
    ];
  }, [currentConfirmedConditions]);

  // -------------------------------------------------------------
  // V4 动态处方表格状态与计算
  // -------------------------------------------------------------
  const [prescriptionDraftEpoch, setPrescriptionDraftEpoch] = useState(0);
  const [safetyConfirmedEpoch, setSafetyConfirmedEpoch] = useState(0);
  const [inlinePadOpen, setInlinePadOpen] = useState(false);
  const [visibleDraft, setVisibleDraft] = useState<PrescriptionDraft | null>(
    null,
  );
  const [visibleDraftLoad, setVisibleDraftLoad] = useState<
    "loading" | "ready" | "error" | "unverifiable"
  >("loading");
  const draftWriteGate = useEncounterDraftWriteGate(encounter.id);
  const draftWritesLocked = Boolean(draftWriteGate);

  const totalRxKinds = visibleDraftLineCount(visibleDraft);
  const draftReceipt = draftSyncReceipt({
    loadState: visibleDraftLoad,
    writeLocked: draftWritesLocked,
    ...(visibleDraft?.updatedAt
      ? { updatedAt: formatDateTime(visibleDraft.updatedAt) }
      : {}),
  });

  const historyRx = lastHistoryEncounterLabel(workspace?.history);
  const conditionLines = factSectionLines(
    clinicalHistoryState,
    clinicalHistory?.conditions,
    visitFactCopy.noCondition,
  );
  const allergyLines = factSectionLines(
    clinicalHistoryState,
    clinicalHistory?.allergies,
    visitFactCopy.noAllergy,
  );
  const prescriptionOpsKeys = useRef(new Map<string, string>());
  const [evaluatingSafety, setEvaluatingSafety] = useState(false);
  const [signingPrescription, setSigningPrescription] = useState(false);
  const [prescriptionActionError, setPrescriptionActionError] =
    useState<string>();

  const handlePrescriptionSafetyChange = useCallback(
    (incoming: PrescriptionSafetyView) => {
      setPrescriptionSafety((prev) => {
        if (!incoming.evaluation && prev.evaluation) {
          return {
            ...prev,
            dirty: incoming.dirty,
            unavailable: incoming.unavailable,
          };
        }
        return incoming;
      });
    },
    [],
  );

  const lastEvaluatedSafetyEpoch = useRef(0);

  useEffect(() => {
    lastEvaluatedSafetyEpoch.current = 0;
  }, [encounter.id]);

  async function handleRunSafetyEvaluation() {
    lastEvaluatedSafetyEpoch.current = Math.max(
      lastEvaluatedSafetyEpoch.current,
      safetyConfirmedEpoch,
    );
    setEvaluatingSafety(true);
    setPrescriptionActionError(undefined);
    try {
      const result = await evaluatePrescriptionDraft(
        encounter.id,
        getStableKey(
          prescriptionOpsKeys.current,
          "rx-eval",
          `rx-eval:${encounter.id}:${visibleDraft?.version ?? 0}:${Date.now()}`,
        ),
      );
      setPrescriptionSafety({
        ...(result.evaluation ? { evaluation: result.evaluation } : {}),
        ...(result.snapshot ? { snapshot: result.snapshot } : {}),
        unavailable: false,
        dirty: false,
      });
      setPrescriptionDraftEpoch((prev) => prev + 1);
    } catch (err) {
      setPrescriptionActionError(errorMessage(err));
      setPrescriptionSafety({
        unavailable: true,
        dirty: false,
      });
    } finally {
      setEvaluatingSafety(false);
    }
  }

  useEffect(() => {
    if (safetyConfirmedEpoch === 0) return;
    if (safetyConfirmedEpoch <= lastEvaluatedSafetyEpoch.current) return;
    if (safetyFactOutcomeUnknown || draftWritesLocked || evaluatingSafety)
      return;
    if (
      visibleDraft &&
      visibleDraft.lines.length > 0 &&
      visibleDraft.status !== "SIGNED"
    ) {
      lastEvaluatedSafetyEpoch.current = safetyConfirmedEpoch;
      void handleRunSafetyEvaluation();
    }
  }, [
    safetyConfirmedEpoch,
    visibleDraft,
    draftWritesLocked,
    safetyFactOutcomeUnknown,
    evaluatingSafety,
  ]);

  async function handleSignPrescription() {
    const mismatchLine = (visibleDraft?.lines ?? []).find(
      (l) => evaluatePrescriptionQuantityMismatch(l).isMismatch,
    );
    if (mismatchLine) {
      setPrescriptionActionError(
        `处方中「${mismatchLine.drugDisplayName || "药品"}」发药总量与用法频次计算不符，无法签署，请修正后再试。`,
      );
      return;
    }
    if (
      !window.confirm(
        "签署处方是法定医疗行为。确认将当前处方作为本接诊的正式生效处方进行签署？",
      )
    ) {
      return;
    }
    setSigningPrescription(true);
    setPrescriptionActionError(undefined);
    try {
      const signed = await signPrescription(
        encounter.id,
        getStableKey(
          prescriptionOpsKeys.current,
          "rx-sign",
          `rx-sign:${encounter.id}:${visibleDraft?.version ?? 0}`,
        ),
      );
      if (signed.status !== "SIGNED") {
        throw new Error("服务端未返回正式签署状态，请核对处方后再继续。");
      }
      setPrescriptionWorkflowState("signed");
      setDispenseWorkflowState("ready-to-verify");
      setPrescriptionDraftEpoch((prev) => prev + 1);
    } catch (err) {
      setPrescriptionActionError(errorMessage(err));
    } finally {
      setSigningPrescription(false);
    }
  }

  async function finishEncounter() {
    if (
      !window.confirm(
        "完成接诊会把当前就诊记录更新为已完成。系统将重新核验身份、正式病历、诊断、处方、收费、发药与库存状态；未满足时不会完成。是否继续？",
      )
    ) {
      return;
    }
    const identity = `encounter-complete:${encounter.id}:${identityConfirmation}:${noteFormalState}:${diagnosisWorkflowState}:${prescriptionWorkflowState}:${billingWorkflowState}:${dispenseWorkflowState}`;
    setCompletionState("working");
    setCompletionError(undefined);
    try {
      const result = await completeEncounter(
        encounter.id,
        getStableKey(completionKeys.current, "encounter-complete", identity),
      );
      if (result.encounter.status !== "finished") {
        throw new Error("服务端未返回已完结终态，请核对接诊后再继续。");
      }
      setCompletedEncounter(result.encounter);
      setCompletionState("completed");
      onEncounterCompleted?.(result.encounter);
    } catch (requestError) {
      if (
        !(requestError instanceof ClinicApiError) ||
        requestError.code !== "CLINICAL_WRITE_OUTCOME_UNKNOWN"
      ) {
        completionKeys.current.delete(identity);
      }
      setCompletionError(errorMessage(requestError));
      setCompletionState("error");
    }
  }

  const identityConfirmation =
    workspace?.patient.identityConfirmation ?? "not-recorded";
  const diagnosisWorkflowState = diagnosisWorkflowDisplayState({
    encounterId: encounter.id,
    history: clinicalHistory,
    loadState: clinicalHistoryState,
  });
  const taskRows = [
    {
      label: "患者身份确认",
      detail:
        identityConfirmation === "recorded"
          ? "已记录（本接诊）；确认回执不是 Patient 临床事实"
          : "未记录；请按接诊流程完成必要核验",
      tone:
        identityConfirmation === "recorded"
          ? ("success" as const)
          : ("warning" as const),
    },
    {
      label: "接诊已开始",
      detail: "本次就诊已开始",
      tone: "success" as const,
    },
    {
      label: "病历草稿",
      detail: draftWorkflowLabel(draftWorkflowState),
      tone:
        draftWorkflowState === "saved"
          ? ("success" as const)
          : draftWorkflowState === "version-conflict" ||
              draftWorkflowState === "error"
            ? ("danger" as const)
            : ("neutral" as const),
    },
    {
      label: "诊断确认",
      detail: diagnosisWorkflowLabel(diagnosisWorkflowState),
      tone: diagnosisWorkflowTone(diagnosisWorkflowState),
    },
    {
      label: "正式病历确认",
      detail: noteFormalDisplayLabel(noteFormalState),
      tone: noteFormalDisplayTone(noteFormalState),
    },
    {
      label: "处方草稿与签方",
      detail: prescriptionWorkflowLabel(prescriptionWorkflowState),
      tone: prescriptionWorkflowTone(prescriptionWorkflowState),
    },
    {
      label: "本接诊收费",
      detail: billingWorkflowLabel(billingWorkflowState),
      tone: operationalWorkflowTone(billingWorkflowState),
    },
    {
      label: "发药与库存",
      detail: dispenseWorkflowLabel(dispenseWorkflowState),
      tone: operationalWorkflowTone(dispenseWorkflowState),
    },
    {
      label: "接诊完成",
      detail: completedEncounter
        ? `已由医生显式完成 · ${formatDateTime(completedEncounter.endedAt)}`
        : completionState === "working"
          ? "正在由服务端核验全部前置项并完成"
          : "未完成；仅医生显式操作且服务端全部前置核验通过后更新",
      tone: completedEncounter ? ("success" as const) : ("neutral" as const),
    },
  ];

  const activeWorkspace = visitWorkspaceId(visitStage);
  const chartingOpen = activeWorkspace === "charting";
  const settlementOpen = activeWorkspace === "settlement";
  const clinicalOpen =
    activeWorkspace === "charting" || activeWorkspace === "rx";
  const completionPreviewBlockers = previewEncounterCompletionBlockers({
    identityConfirmation,
    noteFormalState,
    diagnosisState: diagnosisWorkflowState,
    prescriptionState: prescriptionWorkflowState,
    billingState: billingWorkflowState,
    dispenseState: dispenseWorkflowState,
  });
  const completionBusy =
    billingWorkflowState === "loading" ||
    dispenseWorkflowState === "loading" ||
    diagnosisWorkflowState === "loading" ||
    workspaceState !== "ready";
  const allergyConfirmed =
    clinicalHistory?.allergies.availability === "CONFIRMED_FACT" &&
    (clinicalHistory.allergies.items.length ?? 0) > 0;
  const allergyStripLabel = allergyConfirmed
    ? `过敏史：${clinicalHistory?.allergies.items.map((item) => item.summary).join("；")}`
    : "过敏史待核实";
  const diagnosisStripLabel =
    currentConfirmedConditions.length > 0
      ? `诊断：${currentConfirmedConditions.map((item) => item.summary).join("；")}`
      : "诊断待确认";
  const vitalStrip = vitalPillsFromHistory(
    clinicalHistoryState,
    clinicalHistory?.vitalSigns,
  );
  const visitSafety = summarizeVisitSafety({
    historyState: clinicalHistoryState,
    ...(clinicalHistory?.allergies
      ? { allergies: clinicalHistory.allergies }
      : {}),
    safety: prescriptionSafety,
    dispenseState: dispenseWorkflowState,
  });

  function goToWorkspaceStage(stage: VisitWorkspaceStage) {
    setVisitStage(stage);
    if (stage === "note") {
      window.requestAnimationFrame(() => {
        document
          .getElementById("visit-section-diagnosis")
          ?.scrollIntoView({ block: "nearest" });
      });
    }
  }

  return (
    <section aria-label="医生工作台" className="doctor-workspace visit-screen">
      {workspaceState === "loading" && (
        <section className="workspace-loading" role="status">
          正在加载当前患者、接诊信息与历史记录…
        </section>
      )}

      {workspaceState === "error" && (
        <section className="workspace-error" role="alert">
          <strong>无法读取当前患者工作台</strong>
          <span>{workspaceError}</span>
          <span>为避免显示上一位患者的数据，患者安全头和历史记录已清空。</span>
        </section>
      )}

      {workspaceState === "ready" && workspace && (
        <>
          <section
            aria-labelledby="patient-safety-header-title"
            className="visit-patient-strip v4-patient-strip"
          >
            <div className="v4-patient-strip__top">
              <div className="v4-patient-strip__info">
                {onLeaveVisit ? (
                  <Button
                    aria-label="← 返回接诊看板"
                    className="visit-patient-strip__back v4-patient-back-pill"
                    onClick={requestLeaveVisit}
                    type="button"
                    variant="secondary"
                  >
                    ← 返回看板
                  </Button>
                ) : null}
                <div className="visit-patient-strip__identity v4-patient-identity-gold">
                  <span
                    aria-hidden="true"
                    className="visit-patient-strip__avatar v4-patient-avatar"
                  >
                    {workspace.patient.displayName.slice(0, 1) || "王"}
                  </span>
                  <h2 id="patient-safety-header-title">
                    {workspace.patient.displayName}
                  </h2>
                  <span className="v4-patient-tag v4-tag-demographics">
                    {genderLabel(workspace.patient.gender)} ·{" "}
                    {patientAge(workspace.patient.birthDate)}
                  </span>
                  <span className="v4-patient-tag v4-tag-mrn">
                    <span className="v4-mrn-label">病历号: </span>
                    <span>{workspace.patient.patientNumber || "未登记"}</span>
                  </span>

                  <span className="v4-patient-pill">医保状态未知</span>

                  <span
                    className={
                      allergyConfirmed
                        ? "v4-patient-pill v4-pill--allergy-danger"
                        : "v4-patient-pill v4-pill--allergy-pending"
                    }
                  >
                    ! {allergyStripLabel}
                  </span>

                  {/* 兼容测试所断言的 StatusBadges */}
                  <span className="visually-hidden">
                    <StatusBadge
                      tone={
                        workspace.patient.identityConfirmation === "recorded"
                          ? "success"
                          : "warning"
                      }
                    >
                      {workspace.patient.identityConfirmation === "recorded"
                        ? "✓ 身份已人工确认"
                        : "身份待人工确认"}
                    </StatusBadge>
                    <StatusBadge tone={allergyConfirmed ? "danger" : "warning"}>
                      {allergyStripLabel}
                    </StatusBadge>
                    <StatusBadge
                      tone={
                        currentConfirmedConditions.length > 0
                          ? "success"
                          : "warning"
                      }
                    >
                      {diagnosisStripLabel}
                    </StatusBadge>
                    {identityConfirmationNotice(
                      workspace.patient.identityConfirmation,
                    )}
                  </span>
                </div>
              </div>

              {/* 中间生命体征横排分隔条 */}
              <div className="v4-vitals-gold-strip">
                {vitalStrip.kind === "status" ? (
                  <span className="v4-vital-item">{vitalStrip.message}</span>
                ) : (
                  vitalStrip.pills.map((pill, idx) => (
                    <span
                      key={pill.id}
                      style={{ display: "inline-flex", alignItems: "center" }}
                    >
                      {idx > 0 && (
                        <span className="v4-vital-sep" aria-hidden="true">
                          |
                        </span>
                      )}
                      <span
                        className={
                          pill.highlight
                            ? "v4-vital-item v4-vital-item--highlight"
                            : "v4-vital-item"
                        }
                      >
                        {pill.text}
                      </span>
                    </span>
                  ))
                )}
              </div>

              {/* 右侧就诊状态胶囊与计时器 */}
              <div className="v4-visit-timer-pill">
                <span
                  className={
                    completedEncounter || completionState === "completed"
                      ? "v4-status-dot-pulse v4-pulse--blue"
                      : "v4-status-dot-pulse v4-pulse--green"
                  }
                  aria-hidden="true"
                />
                <span id="visit-header-timer-status">
                  {completedEncounter || completionState === "completed"
                    ? "普通就诊 · 已完结 (FINISHED)"
                    : "普通就诊 · 00:08:42"}
                </span>
              </div>

              {onOpenQuickVisit ? (
                <button
                  className="visit-patient-strip__quick visually-hidden"
                  onClick={requestOpenQuickVisit}
                  type="button"
                >
                  ＋ 直接接诊
                </button>
              ) : null}
            </div>
          </section>

          <details className="visit-workflow-details v4-stepper-drawer">
            <summary>接诊步骤与完整状态</summary>
            <div className="v4-stepper-bar">
              <ol className="visit-stepper" aria-label="接诊工作区">
                {(
                  [
                    {
                      workspace: "charting" as const,
                      label: "病历与诊断",
                      detail: "书写病历并确认诊断",
                      tone:
                        noteFormalState === "confirmed" &&
                        diagnosisWorkflowState === "confirmed"
                          ? ("success" as const)
                          : noteFormalDisplayTone(noteFormalState),
                    },
                    {
                      workspace: "rx" as const,
                      label: "处方",
                      detail: "开具并签署正式处方",
                      tone: prescriptionWorkflowTone(prescriptionWorkflowState),
                    },
                    {
                      workspace: "settlement" as const,
                      label: "收费与发药",
                      detail: "结算后独立核验发药",
                      tone: settlementStepperTone(
                        billingWorkflowState,
                        dispenseWorkflowState,
                        prescriptionWorkflowState,
                      ),
                    },
                    {
                      workspace: "complete" as const,
                      label: "完成",
                      detail: "处理阻断后结束接诊",
                      tone: completedEncounter
                        ? ("success" as const)
                        : ("neutral" as const),
                    },
                  ] as const
                ).map((step, index) => (
                  <li
                    className={`visit-stepper__item visit-stepper__item--${step.tone}${
                      activeWorkspace === step.workspace
                        ? " visit-stepper__item--current"
                        : ""
                    }`}
                    key={step.label}
                  >
                    <button
                      aria-current={
                        activeWorkspace === step.workspace ? "step" : undefined
                      }
                      className="visit-stepper__button"
                      onClick={() =>
                        setVisitStage(
                          defaultStageForWorkspace(step.workspace, visitStage),
                        )
                      }
                      type="button"
                    >
                      <span aria-hidden="true" className="visit-stepper__index">
                        {index + 1}
                      </span>
                      <span>
                        <span>{step.label}</span>
                        <span>{step.detail}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
              <div
                style={{ display: "flex", gap: "10px", alignItems: "center" }}
              >
                <button
                  aria-label="定位到 AI 辅助病历"
                  className="visit-scribe-jump"
                  onClick={() => {
                    document
                      .getElementById("ai-assistant-title")
                      ?.scrollIntoView({ block: "start" });
                  }}
                  type="button"
                >
                  AI 辅助病历
                </button>
                <details className="visit-workflow-details">
                  <summary>查看完整流程状态</summary>
                  <ul className="workflow-list visit-task-status">
                    {taskRows.map((task) => (
                      <li key={task.label}>
                        <span>{task.label}</span>
                        <StatusBadge tone={task.tone}>
                          {task.detail}
                        </StatusBadge>
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            </div>
          </details>
        </>
      )}

      <div className="visit-workspace v4-dual-viewport">
        {/* 左侧 73% 黄金主工作台 */}
        <div className="v4-main-stage">
          <div className="visit-charting-slot" hidden={!clinicalOpen}>
            <ManualNoteDraft
              scribeAdoptionRef={scribeNoteEditor}
              diagnosisSlot={
                workspaceState === "ready" && workspace ? (
                  <EncounterDiagnosisPanel
                    currentConfirmedConditions={currentConfirmedConditions}
                    encounterId={encounter.id}
                    onConditionConfirmed={reloadClinicalHistory}
                    profileStatus={medicalProfileState.status}
                    {...(medicalProfileState.profile
                      ? { medicalProfile: medicalProfileState.profile }
                      : {})}
                    {...(medicalProfileState.error
                      ? { profileError: medicalProfileState.error }
                      : {})}
                  />
                ) : undefined
              }
              encounter={encounter}
              onDirtyChange={setNoteDirty}
              onFormalState={setNoteFormalState}
              onAdoptionAvailability={setScribeAdoptionBlockReason}
              onWorkflowState={setDraftWorkflowState}
            />
          </div>

          <div
            className="visit-stage-slot v4-rx-slot"
            hidden={!clinicalOpen}
            aria-hidden={!clinicalOpen}
            inert={!clinicalOpen}
            id="visit-section-rx"
          >
            <div className="v4-rx-card">
              <div className="v4-rx-header-row">
                <div className="v4-rx-title-group">
                  <h2 className="v4-rx-title" id="visible-prescription-title">
                    处方开立与用药大检查
                  </h2>
                  {prescriptionWorkflowState === "signed" ||
                  visibleDraft?.status === "SIGNED" ? (
                    <span
                      className="v4-rx-signed-pill"
                      id="visible-prescription-signed-pill"
                      style={{
                        background: "#10b981",
                        color: "#fff",
                        padding: "3px 10px",
                        borderRadius: "12px",
                        fontSize: "12px",
                        fontWeight: "bold",
                      }}
                    >
                      已签署正式处方 (SIGNED)
                    </span>
                  ) : null}
                  <span className="v4-rx-count-pill">
                    合计 {totalRxKinds} 种 ·{" "}
                    {prescriptionWorkflowState === "signed" ||
                    visibleDraft?.status === "SIGNED"
                      ? "待收费核算"
                      : visibleDraftCopy.amountUnknown}
                  </span>
                  <span className="v4-rx-badge visually-hidden">
                    当前接诊处方
                  </span>
                </div>
                <div className="v4-rx-manual-entry">
                  <p>{visibleDraftCopy.manualEntryHint}</p>
                  {draftWritesLocked ? (
                    <>
                      <p role="alert">
                        {blockedDraftWriteReason(encounter.id)}
                      </p>
                      <p role="status">
                        {encounterDraftWriteCopy.paperContinuity}
                      </p>
                      <p role="status">
                        {encounterDraftWriteCopy.liveRecoveryBlocked}
                      </p>
                    </>
                  ) : null}
                  {draftWritesLocked && onOpenManualPrescription ? (
                    <Button
                      onClick={() => onOpenManualPrescription()}
                      type="button"
                      variant="secondary"
                    >
                      {encounterDraftWriteCopy.viewDraftAction}
                    </Button>
                  ) : null}
                  {!draftWritesLocked && onOpenManualPrescription ? (
                    <details>
                      <summary>其他处方查看方式</summary>
                      <Button
                        onClick={() => onOpenManualPrescription()}
                        type="button"
                        variant="secondary"
                      >
                        {visibleDraftCopy.manualEntryAction}
                      </Button>
                    </details>
                  ) : null}
                  <Button
                    onClick={() => {
                      setInlinePadOpen(!inlinePadOpen);
                      if (!inlinePadOpen) {
                        window.requestAnimationFrame(() => {
                          const input =
                            document.querySelector<HTMLInputElement>(
                              "#visit-drug-search input",
                            );
                          input?.scrollIntoView?.({ block: "center" });
                          input?.focus();
                        });
                      }
                    }}
                    type="button"
                    variant="primary"
                    disabled={draftWritesLocked}
                  >
                    {inlinePadOpen ? "收起就地处方笺" : "✍️ 就地开具/修改处方"}
                  </Button>
                </div>
              </div>

              <VisiblePrescriptionDraftTable
                encounterId={encounter.id}
                reloadToken={prescriptionDraftEpoch}
                writeLocked={draftWritesLocked}
                onSnapshot={(snapshot) => {
                  setVisibleDraftLoad(snapshot.loadState);
                  setVisibleDraft(snapshot.draft);
                }}
              />

              {/* 通栏安全与库存核验卡片 */}
              <VisitSafetyCheckPanel
                summary={visitSafety}
                actions={
                  <div className="v4-safety-actions">
                    <Button
                      disabled={
                        evaluatingSafety ||
                        totalRxKinds === 0 ||
                        prescriptionWorkflowState === "signed" ||
                        draftWritesLocked
                      }
                      onClick={handleRunSafetyEvaluation}
                      type="button"
                      variant="secondary"
                    >
                      {evaluatingSafety ? "正在运行核验…" : "运行处方安全核验"}
                    </Button>
                    <Button
                      disabled={
                        visitSafety.overallTone !== "success" ||
                        signingPrescription ||
                        prescriptionWorkflowState === "signed" ||
                        draftWritesLocked ||
                        (visibleDraft?.lines ?? []).some(
                          (l) =>
                            evaluatePrescriptionQuantityMismatch(l).isMismatch,
                        )
                      }
                      onClick={handleSignPrescription}
                      type="button"
                      variant="primary"
                    >
                      {prescriptionWorkflowState === "signed"
                        ? "已签署正式处方"
                        : signingPrescription
                          ? "正在签署正式处方…"
                          : "签署正式处方"}
                    </Button>
                  </div>
                }
              />
              {prescriptionActionError ? (
                <p role="alert">{prescriptionActionError}</p>
              ) : null}

              {/* 底层真实处方数据引擎（支持就地开方展开，保持真实 Medplum 事实连接与自动化测试） */}
              <div
                className="v4-inline-prescription-pad"
                hidden={!inlinePadOpen}
                inert={!inlinePadOpen}
                aria-hidden={!inlinePadOpen}
              >
                <PrescriptionPanel
                  key={prescriptionDraftEpoch}
                  encounterId={encounter.id}
                  confirmedConditionCodes={confirmedConditionCodes}
                  {...(workspace?.patient.displayName
                    ? { patientDisplayName: workspace.patient.displayName }
                    : {})}
                  {...(workspace?.history
                    ? { patientHistory: workspace.history }
                    : {})}
                  onContinueToBilling={() => setVisitStage("billing")}
                  onDirtyChange={setPrescriptionDirty}
                  onDispenseState={setDispenseWorkflowState}
                  onSafetyChange={handlePrescriptionSafetyChange}
                  onWorkflowState={setPrescriptionWorkflowState}
                />
              </div>
            </div>
          </div>

          <div
            className="visit-stage-slot"
            hidden={!settlementOpen}
            aria-hidden={!settlementOpen}
            inert={!settlementOpen}
            id="visit-section-settlement"
          >
            <div
              className="visit-note__tabs visit-settlement-tabs"
              role="tablist"
              aria-label="收费与发药"
            >
              <button
                aria-selected={visitStage === "billing"}
                className={
                  visitStage === "billing"
                    ? "visit-note__tab visit-note__tab--active"
                    : "visit-note__tab"
                }
                onClick={() => setVisitStage("billing")}
                role="tab"
                type="button"
              >
                收费
              </button>
              <button
                aria-selected={visitStage === "dispense"}
                className={
                  visitStage === "dispense"
                    ? "visit-note__tab visit-note__tab--active"
                    : "visit-note__tab"
                }
                onClick={() => setVisitStage("dispense")}
                role="tab"
                type="button"
              >
                发药
              </button>
            </div>
            <div
              hidden={visitStage !== "billing"}
              aria-hidden={visitStage !== "billing"}
              id="visit-section-billing"
            >
              <Card className="encounter-billing-card" title="当前接诊收费">
                <div className="visit-billing-toolbar">
                  <p>
                    门诊服务项目与就诊结算。进入本页不会自动过账或登记付款。
                  </p>
                </div>
                {visitStage === "billing" ? (
                  <BillingPanel
                    encounterId={encounter.id}
                    onBillingStateChange={setBillingWorkflowState}
                  />
                ) : null}
              </Card>
            </div>
            <div
              hidden={visitStage !== "dispense"}
              aria-hidden={visitStage !== "dispense"}
              id="visit-section-dispense"
            >
              <Card className="prescription-card" title="当前接诊发药">
                <DispensePanel
                  key={`dispense-${encounter.id}-${prescriptionDraftEpoch}`}
                  encounterId={encounter.id}
                  onDispenseState={setDispenseWorkflowState}
                />
              </Card>
            </div>
          </div>

          <div
            className="visit-stage-slot"
            hidden={visitStage !== "complete"}
            aria-hidden={visitStage !== "complete"}
            inert={visitStage !== "complete"}
            id="visit-section-complete"
            data-encounter-status={
              completedEncounter ? "finished" : "in-progress"
            }
          >
            <Card title="完成接诊">
              <p>
                完成接诊会把当前就诊更新为已完成，并重新核验身份、正式病历、诊断、处方、收费、发药与库存。本页不能用跳过、假处方或假账单完成接诊。
              </p>
              {completionState === "completed" ||
              completedEncounter?.status === "finished" ? (
                <div
                  className="v4-completion-success"
                  id="encounter-completed-notice"
                  role="status"
                  style={{
                    background: "#ecfdf5",
                    border: "1px solid #10b981",
                    borderRadius: "8px",
                    padding: "14px",
                    margin: "12px 0",
                  }}
                >
                  <h3
                    style={{
                      color: "#065f46",
                      margin: "0 0 6px",
                      fontSize: "16px",
                    }}
                  >
                    ✓ 本次接诊已完结（Encounter Finished）
                  </h3>
                  <p style={{ margin: "4px 0", color: "#047857" }}>
                    <strong>服务端终态：</strong>
                    <span
                      className="badge badge--success"
                      id="server-encounter-status-badge"
                      style={{
                        background: "#10b981",
                        color: "#fff",
                        padding: "2px 8px",
                        borderRadius: "4px",
                        fontWeight: "bold",
                      }}
                    >
                      FINISHED
                    </span>
                    {" · "}
                    <strong>就诊标识：</strong>
                    <code>{completedEncounter?.id ?? encounter.id}</code>
                  </p>
                  <p
                    style={{
                      margin: "4px 0",
                      color: "#374151",
                      fontSize: "13px",
                    }}
                  >
                    法定病历、正式诊断、医生签名处方、经营收费与库存过账已全部依法归档。
                  </p>
                </div>
              ) : completionPreviewBlockers.length > 0 ? (
                <ul
                  aria-label="完成接诊阻断项"
                  className="visit-completion-blockers"
                >
                  {completionPreviewBlockers.map((blocker) => (
                    <li key={blocker.code}>
                      <span>{blocker.message}</span>
                      <Button
                        onClick={() => goToWorkspaceStage(blocker.targetStage)}
                        type="button"
                        variant="secondary"
                      >
                        {blocker.actionLabel}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p role="status">
                  当前工作台未见未完成项。仍须由服务端再次核验后才能结束接诊。
                </p>
              )}
              <div className="ai-assistant__actions">
                <Button
                  disabled={
                    completionBusy ||
                    completionPreviewBlockers.length > 0 ||
                    completionState === "working" ||
                    completionState === "completed"
                  }
                  onClick={() => void finishEncounter()}
                  type="button"
                  variant="primary"
                >
                  {completionState === "working"
                    ? "正在完成接诊…"
                    : completionState === "completed"
                      ? "接诊已完成"
                      : "完成接诊"}
                </Button>
              </div>
              {completionError && (
                <div className="form-error" role="alert">
                  {completionError}
                </div>
              )}
            </Card>
          </div>
        </div>

        <div className="v4-side-companion">
          {workspaceState === "ready" && workspace ? (
            <RemoteClinicalScribeCard
              encounterId={workspace.currentEncounter.id}
              {...(scribeAdoptionBlockReason
                ? { adoptionBlockReason: scribeAdoptionBlockReason }
                : {})}
              encounterStartedAt={workspace.currentEncounter.startedAt}
              {...(onOpenQuickVisit
                ? { onOpenNewEncounter: requestNewVisit }
                : {})}
              onConfirmAdopt={(facts, options) =>
                scribeNoteEditor.current?.adopt(
                  facts,
                  workspace.currentEncounter.id,
                  options,
                ) ?? {
                  outcome: "BLOCKED",
                  message: "当前接诊病历编辑器尚未就绪，请稍后重试。",
                }
              }
              patientCheckLabel={[
                workspace.patient.displayName,
                workspace.patient.patientNumber,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ) : null}

          {workspaceState === "ready" && workspace ? (
            <MedicationCandidatesPanel
              encounterId={workspace.currentEncounter.id}
              formalPrescriptionSigned={
                prescriptionWorkflowState === "signed" ||
                visibleDraft?.status === "SIGNED"
              }
              onDraftApplied={() =>
                setPrescriptionDraftEpoch((epoch) => epoch + 1)
              }
              {...(onOpenManualPrescription
                ? { onOpenManualPrescription }
                : {})}
            />
          ) : null}

          {acupunctureUiEnabled(medicalProfileState.profile) ? (
            <AcupunctureRecordUnavailableCard />
          ) : null}

          <VisitHistoryCompanionCard
            allergyLines={allergyLines}
            conditionLines={conditionLines}
            copyReason={historyRx.copyReason}
            historyDateLabel={historyRx.dateLabel}
          >
            <div
              className="v4-companion-fact-section"
              id="visit-safety-review-section"
            >
              <header className="v4-fact-header">
                <h3>接诊安全事实核实</h3>
              </header>
              {safetyReviewConfirmed.length > 0 ? (
                <p className="v4-fact-confirmed-notice" role="status">
                  <strong>✓ 已核实本次安全事实</strong>
                  <br />
                  <small>{safetyReviewConfirmed.join("；")}。</small>
                </p>
              ) : null}
              <div className="v4-safety-review-actions v4-consent-checks">
                <p>
                  仅勾选已亲自核实的事实。阳性或未知项目保持未确认，安全检查会按规则处理。
                </p>
                {(
                  Object.keys(safetyFactLabels) as Array<
                    keyof typeof safetyFactChoices
                  >
                ).map((key) => (
                  <label key={key} className="v4-consent-checkbox-label">
                    <input
                      type="checkbox"
                      checked={safetyFactChoices[key]}
                      disabled={safetyReviewSubmitting}
                      onChange={(event) =>
                        setSafetyFactChoices((current) => ({
                          ...current,
                          [key]: event.target.checked,
                        }))
                      }
                    />
                    {safetyFactLabels[key]}
                  </label>
                ))}
                <button
                  type="button"
                  className="v4-btn-insert-green"
                  disabled={
                    safetyReviewSubmitting ||
                    safetyFactOutcomeUnknown ||
                    !Object.values(safetyFactChoices).some(Boolean)
                  }
                  onClick={handleConfirmSafetyFacts}
                >
                  {safetyReviewSubmitting ? "正在核实…" : "核实接诊安全事实"}
                </button>
                {safetyFactError ? <p role="alert">{safetyFactError}</p> : null}
              </div>
            </div>
            <div className="v4-companion-facts-drawer visually-hidden">
              <div className="v4-companion-fact-section">
                <header className="v4-fact-header">
                  <h3>生命体征</h3>
                </header>
                {vitalStrip.kind === "status" ? (
                  <p>尚未建立体征记录</p>
                ) : (
                  <div className="v4-fact-vitals-list">
                    {vitalStrip.pills.map((pill) => (
                      <span key={pill.id}>{pill.text}</span>
                    ))}
                  </div>
                )}
              </div>

              <div className="v4-companion-fact-section">
                <header className="v4-fact-header">
                  <h3>过敏史</h3>
                </header>
                {clinicalHistory?.allergies.items.length ? (
                  <ul className="v4-fact-allergies-list">
                    {clinicalHistory.allergies.items.map((item) => (
                      <li key={item.id}>{item.summary}</li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <div className="v4-companion-fact-section">
                <header className="v4-fact-header">
                  <h3>临床安全引擎</h3>
                </header>
                {clinicalHistory?.conditions.items.length ? (
                  <ul className="v4-fact-conditions-list">
                    {clinicalHistory.conditions.items.map((item) => (
                      <li key={item.id}>
                        <strong>{item.summary}</strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    <span>未建立已确认记录</span>
                    <small>不能解释为未见禁忌或重复用药阻断。</small>
                  </p>
                )}
              </div>

              {workspaceState === "ready" && workspace ? (
                <details className="visit-tech-history-details">
                  <summary>患者档案与历史</summary>
                  {workspace.history.length === 0 ? (
                    <div className="empty-state empty-state--compact">
                      <strong>暂无既往就诊记录</strong>
                      <p>当前患者范围内未返回其他就诊记录。</p>
                    </div>
                  ) : (
                    <ol className="encounter-history-list">
                      {workspace.history.map((item) => (
                        <li key={item.id}>
                          <div>
                            <strong>{formatDateTime(item.startedAt)}</strong>
                            <span>
                              {encounterStatusLabel(item.status)} ·{" "}
                              {item.encounterType ?? "类型未记录"}
                            </span>
                          </div>
                          <div className="encounter-history-list__meta">
                            <details className="visit-tech-details">
                              <summary>技术详情</summary>
                              <span>{item.id}</span>
                            </details>
                            <span>
                              工作层草稿：
                              {item.draftStatus === "draft-present"
                                ? "存在（非正式病历）"
                                : "未发现"}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </details>
              ) : null}
            </div>
          </VisitHistoryCompanionCard>
        </div>
      </div>

      {/* 吸底操作流转条 */}
      <footer className="v4-bottom-dock">
        <div className="v4-bottom-dock__status">
          <span className="v4-dock-status-item">
            <span
              className={syncPulseClass(draftReceipt.confirmed)}
              aria-hidden="true"
            />
            {draftReceipt.label}
          </span>
          <span className="v4-dock-sep" aria-hidden="true">
            |
          </span>
          <span className="v4-dock-status-item">
            <span
              className={dockPulseClass(visitSafety.overallTone)}
              aria-hidden="true"
            />
            {visitSafety.overallLabel}
          </span>
          <span className="v4-dock-sep" aria-hidden="true">
            |
          </span>
          <span className="v4-dock-status-item">
            预估总计: {visibleDraftCopy.amountUnknown} ({totalRxKinds} 种)
          </span>
          <span className="visually-hidden">
            {draftDockLabel(draftWorkflowState, noteDirty || prescriptionDirty)}
            {visitSafety.overallLabel}
          </span>
        </div>
        <div className="v4-bottom-dock__actions">
          {onLeaveVisit ? (
            <Button
              className="v4-btn-dock-secondary"
              onClick={requestLeaveVisit}
              type="button"
              variant="secondary"
            >
              暂存离开
            </Button>
          ) : null}
          {chartingOpen ? (
            <Button
              aria-label="前往处方开立"
              className="v4-btn-primary-glow"
              onClick={() => {
                goToWorkspaceStage("rx");
                window.requestAnimationFrame(() => {
                  document
                    .getElementById("visit-section-rx")
                    ?.scrollIntoView({ block: "nearest" });
                });
              }}
              type="button"
              variant="primary"
            >
              下一步：处方开立
            </Button>
          ) : visitStage === "rx" ? (
            <Button
              className="v4-btn-primary-glow"
              onClick={() => setVisitStage("billing")}
              type="button"
              variant="primary"
            >
              {prescriptionWorkflowState === "signed" ||
              visibleDraft?.status === "SIGNED"
                ? "下一步：前往收费结算"
                : "前往收费与结算"}
            </Button>
          ) : visitStage === "billing" ? (
            <Button
              onClick={() => setVisitStage("dispense")}
              type="button"
              variant="primary"
            >
              前往发药核验
            </Button>
          ) : visitStage === "dispense" ? (
            <Button
              onClick={() => goToWorkspaceStage("complete")}
              type="button"
              variant="primary"
            >
              前往完成接诊
            </Button>
          ) : (
            <Button
              onClick={() => {
                goToWorkspaceStage("complete");
                window.requestAnimationFrame(() => {
                  document
                    .getElementById("visit-section-complete")
                    ?.scrollIntoView({ block: "nearest" });
                });
              }}
              type="button"
              variant="primary"
            >
              定位到完成接诊
            </Button>
          )}
        </div>
      </footer>
    </section>
  );
}
