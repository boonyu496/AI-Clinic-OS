import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import { BillingPanel } from "../AppBillingPanel";
import { ClinicalScribePanel } from "../AppClinicalScribePanel";
import { DispensePanel, PrescriptionPanel } from "../AppPrescriptionPanel";
import {
  ClinicApiError,
  completeEncounter,
  confirmEncounterCondition,
  confirmEncounterNote,
  getEncounterBillingStatus,
  getClinicalHistory,
  getDoctorWorkspace,
  getEncounterNoteDraft,
  saveEncounterNoteDraft,
  type ClinicalHistorySection,
  type ClinicalHistoryView,
  type CompletedEncounter,
  type DoctorWorkspace,
  type EncounterNoteFormalState,
  type EncounterSummary,
  type PatientSafetyProfile,
} from "../api/clinic-api";
import {
  mergeScribeFactsIntoNote,
  type ScribeWorkingNoteFacts,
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
import {
  draftDockLabel,
  summarizeVisitSafety,
  vitalPillsFromHistory,
  type PrescriptionSafetyView,
  type VisitSafetySummary,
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

function ManualNoteDraft({
  encounter,
  onWorkflowState,
  onFormalState,
  onDirtyChange,
  aiWorkingFacts,
}: {
  encounter: EncounterSummary;
  onWorkflowState: (state: DraftWorkflowState) => void;
  onFormalState: (state: NoteFormalDisplayState) => void;
  onDirtyChange?: (dirty: boolean) => void;
  aiWorkingFacts?: ScribeWorkingNoteFacts | undefined;
}) {
  const [draftTab, setDraftTab] = useState<VisitDraftTab>("chief");
  const [subjective, setSubjective] = useState("");
  const [objective, setObjective] = useState("");
  const [assessment, setAssessment] = useState("");
  const [plan, setPlan] = useState("");
  const [workingKind, setWorkingKind] = useState<"save" | "confirm">();
  const [error, setError] = useState<string>();
  const [savedVersion, setSavedVersion] = useState<number>();
  const [dirty, setDirty] = useState(false);
  const [formalState, setFormalState] =
    useState<NoteFormalDisplayState>("none");
  const [draftLoadState, setDraftLoadState] = useState<
    "loading" | "ready" | "failed"
  >("loading");
  const idempotencyKeys = useRef(new Map<string, string>());
  const adoptedFactsKey = useRef<string | undefined>(undefined);
  const [scribeFilled, setScribeFilled] = useState(false);
  const working = workingKind !== undefined;
  const readOnly =
    formalState === "confirmed" || formalState === "entered_in_error";

  useEffect(() => {
    let active = true;
    setDraftLoadState("loading");
    setError(undefined);
    setSavedVersion(undefined);
    setDirty(false);
    setFormalState("none");
    setScribeFilled(false);
    adoptedFactsKey.current = undefined;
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

  useEffect(() => {
    if (!aiWorkingFacts || draftLoadState !== "ready" || readOnly) return;
    const factsKey = `${aiWorkingFacts.subjective ?? ""}|${aiWorkingFacts.objective ?? ""}`;
    if (adoptedFactsKey.current === factsKey) return;
    const merged = mergeScribeFactsIntoNote(
      { subjective, objective },
      aiWorkingFacts,
    );
    adoptedFactsKey.current = factsKey;
    if (!merged.changed) return;
    setSubjective(merged.subjective);
    setObjective(merged.objective);
    setScribeFilled(merged.filledFromScribe);
    const payload = {
      ...(merged.subjective.trim()
        ? { subjective: merged.subjective.trim() }
        : {}),
      ...(merged.objective.trim()
        ? { objective: merged.objective.trim() }
        : {}),
      ...(assessment.trim() ? { assessment: assessment.trim() } : {}),
      ...(plan.trim() ? { plan: plan.trim() } : {}),
      ...(savedVersion !== undefined ? { expectedVersion: savedVersion } : {}),
    };
    if (
      !payload.subjective &&
      !payload.objective &&
      !payload.assessment &&
      !payload.plan
    ) {
      return;
    }
    let cancelled = false;
    void saveEncounterNoteDraft(
      encounter.id,
      payload,
      getStableKey(
        idempotencyKeys.current,
        "scribe-adopt",
        `scribe-adopt:${encounter.id}:${factsKey}`,
      ),
    )
      .then((note) => {
        if (cancelled) return;
        const nextFormal = displayStateFromNote(note.formalState, true);
        setSavedVersion(note.version);
        setDirty(false);
        setFormalState(nextFormal);
        onWorkflowState("saved");
        onFormalState(nextFormal);
      })
      .catch(() => {
        if (cancelled) return;
        setDirty(true);
        onWorkflowState("unsaved");
      });
    return () => {
      cancelled = true;
    };
    // Adopt only when the working-layer facts or draft load state change.
    // Current field values are read from the ready render, not listed as deps.
  }, [aiWorkingFacts, draftLoadState, readOnly, encounter.id]);

  const hasContent = Boolean(
    subjective.trim() || objective.trim() || assessment.trim() || plan.trim(),
  );

  const fieldsDisabled = draftLoadState !== "ready" || readOnly;

  useEffect(() => {
    onDirtyChange?.(dirty && !readOnly);
  }, [dirty, onDirtyChange, readOnly]);

  function markUnsaved() {
    if (readOnly) return;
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
  const draftTabs: Array<{ id: VisitDraftTab; label: string }> = [
    { id: "chief", label: "主诉" },
    { id: "hpi", label: "现病史" },
    { id: "exam", label: "查体" },
    { id: "dx", label: "诊断" },
    { id: "plan", label: "处置" },
  ];
  const confirmBlockedReason =
    draftLoadState !== "ready"
      ? "请先成功恢复当前接诊草稿，再确认正式病历。"
      : savedVersion === undefined || dirty || !hasContent
        ? "无法确认正式病历：请先保存当前医生草稿。"
        : undefined;

  return (
    <>
      <section
        className="manual-note visit-note v4-soap-card"
        aria-labelledby="manual-note-title"
        id="visit-section-intake"
      >
        <div className="manual-note__header v4-soap-header">
          <div className="v4-soap-title-group">
            <h2 id="manual-note-title">{noteTitle}</h2>
            <p className="v4-note-subtitle">
              请根据患者情况完成病历，必要时可参考右侧信息与 AI 草稿。
            </p>
          </div>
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
        </div>
        <form
          className="manual-note__form"
          id="visit-note-form"
          onSubmit={saveDraft}
          style={{ display: "flex", flexDirection: "column", gap: "20px" }}
        >
          <div
            className="visit-note__tabs"
            role="tablist"
            aria-label="病历段落"
          >
            {draftTabs.map((tab) => (
              <button
                aria-selected={draftTab === tab.id}
                className={
                  draftTab === tab.id
                    ? "visit-note__tab visit-note__tab--active"
                    : "visit-note__tab"
                }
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
            主诉与现病史
            <textarea
              className="v4-textarea-input"
              disabled={fieldsDisabled}
              name="subjective"
              onChange={(event) => {
                setSubjective(event.target.value);
                markUnsaved();
              }}
              placeholder="由医护人员手工记录，或从右侧 AI 伴随听诊一键采纳…"
              rows={5}
              value={subjective}
            />
          </label>

          <div className="v4-soap-field" id="visit-note-objective">
            {!readOnly && (
              <div className="v4-field-header-row">
                <span className="v4-field-label">查体 / 客观检查</span>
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
                placeholder="记录体格检查、体征发现或客观检验情况…"
                rows={5}
                value={objective}
              />
            </label>
          </div>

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
              rows={4}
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
              rows={4}
              value={plan}
            />
          </label>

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
      </section>
      <div className="visit-action-bar">
        {!readOnly ? (
          <>
            <div className="visit-action-bar__save">
              <Button
                disabled={working || draftLoadState !== "ready" || !hasContent}
                form="visit-note-form"
                type="submit"
                variant="secondary"
              >
                {workingKind === "save" ? "正在保存草稿…" : "保存医生草稿"}
              </Button>
              <span>将当前内容保存为草稿，稍后可继续编辑。</span>
            </div>
            <div className="visit-action-bar__confirm">
              <Button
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
              <span>
                {confirmBlockedReason ??
                  "请确认内容准确；正式确认是独立临床动作。"}
              </span>
            </div>
          </>
        ) : (
          <span>正式病历已确认。补正与作废不在当前切片范围内。</span>
        )}
      </div>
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

function clinicTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间未记录";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function VisitSafetyCheckPanel({
  summary,
  onReviewPrescription,
}: {
  summary: VisitSafetySummary;
  onReviewPrescription: () => void;
}) {
  return (
    <div className="v4-safety-check-panel">
      <div className="v4-safety-check-header">
        <div className="v4-safety-title">
          <span aria-hidden="true">🛡️</span>
          <span>处方三维综合安全核验</span>
        </div>
        <StatusBadge tone={summary.overallTone}>
          {summary.overallLabel}
        </StatusBadge>
      </div>
      <div className="v4-safety-grid">
        {summary.dimensions.map((item) => (
          <div className="v4-safety-item" key={item.id}>
            <div className="v4-safety-item-title">
              <span>{item.title}</span>
              <span
                className={`v4-safety-item-status v4-safety-item-status--${item.tone}`}
              >
                {item.statusLabel}
              </span>
            </div>
            <p>{item.detail}</p>
          </div>
        ))}
      </div>
      <div className="v4-companion-actions">
        <Button
          onClick={onReviewPrescription}
          type="button"
          variant="secondary"
        >
          前往处方安全检查
        </Button>
      </div>
    </div>
  );
}

function clinicalSectionChip(
  state: "loading" | "ready" | "error",
  section: ClinicalHistorySection | undefined,
  emptyLabel: string,
): string {
  if (state === "loading") return "读取中";
  if (state === "error" || !section) return "来源不可用";
  if (section.availability === "NOT_AVAILABLE") return "来源不可用";
  if (
    section.availability === "NO_CONFIRMED_RECORD" ||
    section.items.length === 0
  ) {
    return emptyLabel;
  }
  return section.items.map((item) => item.summary).join("；");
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

const COMMON_DIAGNOSES = [
  { code: "J06.9", display: "急性上呼吸道感染" },
  { code: "I10", display: "原发性高血压" },
  { code: "E11.9", display: "2型糖尿病" },
  { code: "M10.9", display: "痛风" },
  { code: "K29.7", display: "胃炎" },
  { code: "J20.9", display: "急性支气管炎" },
];

function EncounterDiagnosisPanel({
  encounterId,
  currentConfirmedConditions,
  onConditionConfirmed,
}: {
  encounterId: string;
  currentConfirmedConditions: Array<{
    id: string;
    summary: string;
    statusLabel: string;
    recordedAt?: string;
  }>;
  onConditionConfirmed: () => void;
}) {
  const [selectedCode, setSelectedCode] = useState(
    COMMON_DIAGNOSES[0]?.code ?? "J06.9",
  );
  const [customDisplay, setCustomDisplay] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [isCustom, setIsCustom] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "error" | "success">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState<string | undefined>();

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    const code = isCustom ? customCode.trim() : selectedCode;
    const display = isCustom
      ? customDisplay.trim()
      : COMMON_DIAGNOSES.find((d) => d.code === selectedCode)?.display ||
        selectedCode;

    if (!code || !display) {
      setErrorMessage("请选择或输入诊断编码与诊断名称");
      return;
    }

    if (
      !window.confirm(
        `确定将【${display} (${code})】作为当前接诊的正式临床诊断签署并确认？签署后将作为法定事实写入临床记录。`,
      )
    ) {
      return;
    }

    setStatus("saving");
    setErrorMessage(undefined);
    try {
      await confirmEncounterCondition(encounterId, {
        code: [
          {
            system: "http://hl7.org/fhir/sid/icd-10",
            code,
            display,
          },
        ],
      });
      setStatus("success");
      onConditionConfirmed();
    } catch (err) {
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : "诊断确认签署失败");
    }
  }

  return (
    <div
      className="encounter-diagnosis-panel"
      style={{ display: "flex", flexDirection: "column", gap: "1rem" }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>
            Clinical Assessment
          </p>
          <h3 style={{ margin: 0 }}>接诊临床诊断签署</h3>
        </div>
        <StatusBadge
          tone={currentConfirmedConditions.length > 0 ? "success" : "warning"}
        >
          {currentConfirmedConditions.length > 0
            ? `已确认本接诊诊断 (${currentConfirmedConditions.length})`
            : "待确认"}
        </StatusBadge>
      </div>

      <p
        style={{
          margin: 0,
          fontSize: "0.875rem",
          color: "var(--color-text-secondary, #64748b)",
        }}
      >
        诊断确认属于医师法定医疗动作。确认后进入本接诊正式诊断，并用于处方安全检查。
      </p>

      {currentConfirmedConditions.length > 0 && (
        <div
          style={{
            background: "rgba(16, 185, 129, 0.08)",
            padding: "0.75rem",
            borderRadius: "6px",
            border: "1px solid rgba(16, 185, 129, 0.2)",
          }}
        >
          <strong style={{ fontSize: "0.875rem", color: "#065f46" }}>
            当前接诊已确认诊断：
          </strong>
          <ul
            style={{
              margin: "0.5rem 0 0",
              paddingLeft: "1.25rem",
              fontSize: "0.875rem",
            }}
          >
            {currentConfirmedConditions.map((cond) => (
              <li key={cond.id}>
                <strong>{cond.summary}</strong>
                <span
                  style={{
                    marginLeft: "0.5rem",
                    fontSize: "0.75rem",
                    color: "#059669",
                  }}
                >
                  （已医生签署确认）
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form
        onSubmit={handleConfirm}
        style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
      >
        <div
          style={{
            display: "flex",
            gap: "0.5rem",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <label style={{ fontSize: "0.875rem", fontWeight: 500 }}>
            诊断模式：
          </label>
          <Button
            type="button"
            variant={!isCustom ? "primary" : "secondary"}
            onClick={() => setIsCustom(false)}
          >
            常见门诊诊断
          </Button>
          <Button
            type="button"
            variant={isCustom ? "primary" : "secondary"}
            onClick={() => setIsCustom(true)}
          >
            自定义 ICD-10 录入
          </Button>
        </div>

        {!isCustom ? (
          <div>
            <label
              style={{
                display: "block",
                fontSize: "0.875rem",
                marginBottom: "0.25rem",
              }}
            >
              选择常用诊断：
            </label>
            <select
              value={selectedCode}
              onChange={(e) => setSelectedCode(e.target.value)}
              style={{
                width: "100%",
                padding: "0.5rem",
                borderRadius: "4px",
                border: "1px solid #cbd5e1",
                background: "white",
              }}
            >
              {COMMON_DIAGNOSES.map((diag) => (
                <option key={diag.code} value={diag.code}>
                  {diag.display} (ICD-10: {diag.code})
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <div style={{ flex: 2 }}>
              <label
                style={{
                  display: "block",
                  fontSize: "0.875rem",
                  marginBottom: "0.25rem",
                }}
              >
                诊断名称：
              </label>
              <input
                type="text"
                placeholder="例如：急性胃肠炎"
                value={customDisplay}
                onChange={(e) => setCustomDisplay(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.5rem",
                  borderRadius: "4px",
                  border: "1px solid #cbd5e1",
                }}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label
                style={{
                  display: "block",
                  fontSize: "0.875rem",
                  marginBottom: "0.25rem",
                }}
              >
                ICD-10 编码：
              </label>
              <input
                type="text"
                placeholder="例如：K52.9"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.5rem",
                  borderRadius: "4px",
                  border: "1px solid #cbd5e1",
                }}
              />
            </div>
          </div>
        )}

        {errorMessage && (
          <div role="alert" style={{ color: "#b91c1c", fontSize: "0.875rem" }}>
            {errorMessage}
          </div>
        )}

        <div>
          <Button type="submit" disabled={status === "saving"}>
            {status === "saving" ? "正在确认诊断…" : "确认签署当前诊断"}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function DoctorWorkspacePanel({
  encounter,
  onLeaveVisit,
  onOpenQuickVisit,
}: {
  encounter: EncounterSummary;
  operatorLabel?: string;
  onLeaveVisit?: () => void;
  onOpenQuickVisit?: () => void;
}) {
  const [workspace, setWorkspace] = useState<DoctorWorkspace>();
  const [workspaceState, setWorkspaceState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [workspaceError, setWorkspaceError] = useState<string>();
  const [draftWorkflowState, setDraftWorkflowState] =
    useState<DraftWorkflowState>("loading");
  const [noteFormalState, setNoteFormalState] =
    useState<NoteFormalDisplayState>("none");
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
  const [clinicalHistoryError, setClinicalHistoryError] = useState<string>();
  const [completedEncounter, setCompletedEncounter] =
    useState<CompletedEncounter>();
  const [completionState, setCompletionState] = useState<
    "idle" | "working" | "completed" | "error"
  >("idle");
  const [completionError, setCompletionError] = useState<string>();
  const [visitStage, setVisitStage] = useState<VisitWorkspaceStage>("note");
  const [noteDirty, setNoteDirty] = useState(false);
  const [prescriptionDirty, setPrescriptionDirty] = useState(false);
  const [scribeWorkingFacts, setScribeWorkingFacts] = useState<
    ScribeWorkingNoteFacts | undefined
  >(undefined);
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
    setScribeWorkingFacts(undefined);
    setPrescriptionSafety({ dirty: false, unavailable: false });
    completionKeys.current.clear();

    void getDoctorWorkspace(encounter.id)
      .then((result) => {
        if (!active) return;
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
      setCompletedEncounter(result.encounter);
      setCompletionState("completed");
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
                    className="visit-patient-strip__back"
                    onClick={requestLeaveVisit}
                    type="button"
                    variant="secondary"
                  >
                    ← 返回接诊看板
                  </Button>
                ) : null}
                <div className="visit-patient-strip__identity">
                  <span
                    aria-hidden="true"
                    className="visit-patient-strip__avatar v4-patient-avatar"
                  >
                    患
                  </span>
                  <h2 id="patient-safety-header-title">
                    {workspace.patient.displayName}
                  </h2>
                  <span>
                    {genderLabel(workspace.patient.gender)}{" "}
                    {patientAge(workspace.patient.birthDate)}
                  </span>
                  <span>
                    {workspace.patient.patientNumber ?? "患者号未记录"}
                  </span>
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
                  <StatusBadge tone={allergyConfirmed ? "success" : "warning"}>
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
                  <span className="visually-hidden">
                    {identityConfirmationNotice(
                      workspace.patient.identityConfirmation,
                    )}
                  </span>
                </div>
              </div>

              <div className="v4-vitals-strip">
                {vitalStrip.kind === "status" ? (
                  <span className="v4-vital-pill">{vitalStrip.message}</span>
                ) : (
                  vitalStrip.pills.map((pill) => (
                    <span
                      className={
                        pill.highlight
                          ? "v4-vital-pill v4-vital-pill--highlight"
                          : "v4-vital-pill"
                      }
                      key={pill.id}
                    >
                      {pill.text}
                    </span>
                  ))
                )}
                <div className="visit-patient-strip__visit">
                  <span>本次就诊</span>
                  <strong>
                    {clinicTime(workspace.currentEncounter.startedAt)} · 接诊中
                  </strong>
                  {onOpenQuickVisit ? (
                    <button
                      className="visit-patient-strip__quick"
                      onClick={requestOpenQuickVisit}
                      type="button"
                    >
                      ＋ 直接接诊
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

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
          </section>
        </>
      )}

      <div className="visit-workspace v4-dual-viewport">
        {/* 左侧 73% 黄金主工作台 */}
        <div className="v4-main-stage">
          <div className="visit-charting-slot" hidden={!chartingOpen}>
            <ManualNoteDraft
              aiWorkingFacts={scribeWorkingFacts}
              encounter={encounter}
              onDirtyChange={setNoteDirty}
              onFormalState={setNoteFormalState}
              onWorkflowState={setDraftWorkflowState}
            />
            {workspaceState === "ready" && workspace ? (
              <div id="visit-section-diagnosis">
                <Card className="visit-diagnosis-card" title="当前接诊诊断">
                  <p>
                    病历草稿中的诊断评估不是正式诊断。完成接诊前须确认本次诊断；保存草稿不会一并确认。
                  </p>
                  <EncounterDiagnosisPanel
                    encounterId={encounter.id}
                    currentConfirmedConditions={currentConfirmedConditions}
                    onConditionConfirmed={reloadClinicalHistory}
                  />
                </Card>
              </div>
            ) : null}
          </div>

          <div
            className="visit-stage-slot"
            hidden={visitStage !== "rx"}
            aria-hidden={visitStage !== "rx"}
            inert={visitStage !== "rx"}
            id="visit-section-rx"
          >
            <Card className="prescription-card" title="当前接诊处方">
              <PrescriptionPanel
                encounterId={encounter.id}
                confirmedConditionCodes={confirmedConditionCodes}
                {...(workspace?.history
                  ? { patientHistory: workspace.history }
                  : {})}
                onContinueToBilling={() => setVisitStage("billing")}
                onDirtyChange={setPrescriptionDirty}
                onSafetyChange={setPrescriptionSafety}
                onWorkflowState={setPrescriptionWorkflowState}
              />
            </Card>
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
          >
            <Card title="完成接诊">
              <p>
                完成接诊会把当前就诊更新为已完成，并重新核验身份、正式病历、诊断、处方、收费、发药与库存。返回看板不会执行这一动作。下列阻断仅帮助定位，最终仍以服务端核验为准。
              </p>
              {completionPreviewBlockers.length > 0 ? (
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
              <p>
                无费用或外配处方必须先有服务端明确状态；本页不能用跳过、假处方或假账单完成接诊。拒绝签署处方也不表示免收费。
              </p>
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

          <VisitSafetyCheckPanel
            onReviewPrescription={() => {
              setVisitStage("rx");
              window.requestAnimationFrame(() => {
                document
                  .getElementById("prescription-safety-title")
                  ?.scrollIntoView({ block: "nearest" });
              });
            }}
            summary={visitSafety}
          />
        </div>

        {/* 右侧 27% 伴随辅助视窗 */}
        <div className="v4-side-companion">
          {/* 卡片 1：AI 伴随听诊录音 */}
          {workspaceState === "ready" && workspace ? (
            <div className="v4-companion-card v4-companion-card--purple">
              <div className="v4-companion-card-header">
                <h3>🎙️ AI 伴随听诊与病历生成</h3>
              </div>
              <div className="v4-companion-card-body v4-companion-card-body--flush">
                <ClinicalScribePanel
                  encounterId={workspace.currentEncounter.id}
                  hidden={!chartingOpen && visitStage !== "rx"}
                  onConfirmAdopt={setScribeWorkingFacts}
                  {...(onLeaveVisit ? { onLeave: requestLeaveVisit } : {})}
                  patientCapture={{
                    displayName: workspace.patient.displayName,
                    demographics: `${genderLabel(workspace.patient.gender)} · ${patientAge(workspace.patient.birthDate)}`,
                    ...(workspace.patient.patientNumber
                      ? { patientNumber: workspace.patient.patientNumber }
                      : {}),
                  }}
                  patientCheckLabel={[
                    workspace.patient.displayName,
                    workspace.patient.patientNumber,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
              </div>
            </div>
          ) : null}

          {/* 卡片 2：引导到真实处方检索 / 历史复制，不展示无证据用药候选 */}
          <div className="v4-companion-card v4-companion-card--green">
            <div className="v4-companion-card-header">
              <h3>💊 开方辅助入口</h3>
              <span className="v4-companion-kicker">不自动配药</span>
            </div>
            <div className="v4-companion-card-body">
              <p className="v4-companion-copy">
                当前没有带证据的 L3/L4
                用药候选。不能因病名自动配药，也不能把演示药品写入处方。
              </p>
              {currentConfirmedConditions.length > 0 ? (
                <p className="v4-companion-copy">
                  本接诊已确认 {currentConfirmedConditions.length}{" "}
                  项诊断。诊断名称见患者条与诊断卡，不会据此自动配药。
                </p>
              ) : (
                <p className="v4-companion-copy">本接诊尚未确认正式诊断。</p>
              )}
              <div className="v4-companion-actions">
                <Button
                  onClick={() => {
                    document
                      .getElementById("visit-section-diagnosis")
                      ?.scrollIntoView({ block: "nearest" });
                    if (!chartingOpen) setVisitStage("note");
                  }}
                  type="button"
                  variant="secondary"
                >
                  {currentConfirmedConditions.length > 0
                    ? "查看已确认诊断"
                    : "前往确认诊断"}
                </Button>
                <Button
                  onClick={() => {
                    setVisitStage("rx");
                    window.requestAnimationFrame(() => {
                      document
                        .getElementById("visit-drug-search")
                        ?.scrollIntoView({ block: "nearest" });
                    });
                  }}
                  type="button"
                  variant="primary"
                >
                  前往药品目录检索
                </Button>
                <Button
                  onClick={() => {
                    setVisitStage("rx");
                    window.requestAnimationFrame(() => {
                      document
                        .getElementById("visit-prescription-reuse")
                        ?.scrollIntoView({ block: "nearest" });
                    });
                  }}
                  type="button"
                  variant="secondary"
                >
                  复制本患者已签处方
                </Button>
              </div>
            </div>
          </div>

          {/* 卡片 3：既往史与体征安全信息 */}
          {workspaceState === "ready" && workspace && (
            <aside className="visit-rail" aria-label="患者与安全信息">
              <section className="visit-rail__card">
                <header>
                  <h3>生命体征</h3>
                  <span className="visit-rail__meta">
                    {clinicalHistory?.vitalSigns.items[0]?.recordedAt
                      ? `${clinicTime(clinicalHistory.vitalSigns.items[0].recordedAt)} 测量`
                      : "尚无已确认测量"}
                  </span>
                </header>
                {clinicalHistoryState === "ready" &&
                clinicalHistory?.vitalSigns.items.length ? (
                  <dl className="visit-vitals-grid">
                    {clinicalHistory.vitalSigns.items
                      .slice(0, 4)
                      .map((item) => (
                        <div key={item.id}>
                          <dt>{item.statusLabel || "已确认体征"}</dt>
                          <dd>{item.summary}</dd>
                        </div>
                      ))}
                  </dl>
                ) : clinicalHistoryState === "ready" ? (
                  <p>未建立已确认生命体征记录。</p>
                ) : clinicalHistoryState === "loading" ? (
                  <p role="status">正在读取生命体征…</p>
                ) : (
                  <p role="alert">生命体征来源不可用，未当作正常。</p>
                )}
              </section>
              <section className="visit-rail__card visit-rail__card--warning">
                <header>
                  <h3>过敏史</h3>
                  <StatusBadge
                    tone={
                      clinicalHistory?.allergies.availability ===
                      "CONFIRMED_FACT"
                        ? "success"
                        : "warning"
                    }
                  >
                    {clinicalHistory?.allergies.availability ===
                    "CONFIRMED_FACT"
                      ? "已确认"
                      : "待核实"}
                  </StatusBadge>
                </header>
                {clinicalHistoryState === "ready" &&
                clinicalHistory?.allergies.items.length ? (
                  <ul className="visit-rail__fact-list">
                    {clinicalHistory.allergies.items.map((item) => (
                      <li key={item.id}>{item.summary}</li>
                    ))}
                  </ul>
                ) : clinicalHistoryState === "ready" ? (
                  <p>未建立已确认过敏记录。这不是无已知过敏。</p>
                ) : clinicalHistoryState === "error" ? (
                  <p role="alert">
                    临床历史不可用：{clinicalHistoryError}
                    。未将其解释为无过敏。
                  </p>
                ) : (
                  <p role="status">正在读取过敏史…</p>
                )}
              </section>
              <section className="visit-rail__card visit-rail__card--safety">
                <header>
                  <h3>临床安全引擎</h3>
                  <span className="visit-rail__meta">依据已确认事实</span>
                </header>
                <ul className="visit-safety-list">
                  <li className="visit-safety-list__danger">
                    <strong>过敏史</strong>
                    <span>
                      {clinicalSectionChip(
                        clinicalHistoryState,
                        clinicalHistory?.allergies,
                        "未建立已确认记录",
                      )}
                    </span>
                  </li>
                  <li className="visit-safety-list__warning">
                    <strong>患者病史</strong>
                    <span>
                      {clinicalSectionChip(
                        clinicalHistoryState,
                        clinicalHistory?.conditions,
                        "未建立已确认记录",
                      )}
                    </span>
                  </li>
                  <li>
                    <strong>药物相互作用</strong>
                    <span>
                      {prescriptionWorkflowState === "none"
                        ? "待处方步骤检查"
                        : prescriptionWorkflowLabel(prescriptionWorkflowState)}
                    </span>
                  </li>
                  <li>
                    <strong>处方剂量</strong>
                    <span>待处方步骤运行确定性安全检查</span>
                  </li>
                </ul>
                <p className="visit-safety-footnote">
                  未评估或来源不完整时不会显示“安全通过”。
                </p>
              </section>
              <details className="visit-rail__extras">
                <summary>患者档案与历史</summary>
                <section className="visit-rail__card">
                  <header>
                    <h3>患者档案</h3>
                    <span className="visit-rail__meta">补充信息</span>
                  </header>
                  <dl>
                    <div>
                      <dt>出生日期</dt>
                      <dd>{workspace.patient.birthDate ?? "未记录"}</dd>
                    </div>
                    <div>
                      <dt>联系方式</dt>
                      <dd>当前工作区未提供</dd>
                    </div>
                  </dl>
                </section>
                <section className="visit-rail__card">
                  <header>
                    <h3>历史就诊记录</h3>
                  </header>
                  {workspace.history.length === 0 ? (
                    <div className="empty-state empty-state--compact">
                      <span aria-hidden="true" className="empty-check">
                        ·
                      </span>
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
                            {item.clinicianDisplay && (
                              <span>{item.clinicianDisplay}</span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                  <Button
                    onClick={() => {
                      setVisitStage("rx");
                      window.requestAnimationFrame(() => {
                        document
                          .getElementById("visit-prescription-reuse")
                          ?.scrollIntoView({ block: "nearest" });
                      });
                    }}
                    type="button"
                    variant="secondary"
                  >
                    到处方区复制已签处方
                  </Button>
                </section>
              </details>
            </aside>
          )}
        </div>
      </div>

      {/* 吸底操作流转条 */}
      <footer className="v4-bottom-dock">
        <div className="v4-bottom-dock__status">
          <span>
            {draftDockLabel(draftWorkflowState, noteDirty || prescriptionDirty)}
          </span>
          <span className="v4-bottom-dock__rule" aria-hidden="true">
            |
          </span>
          <span>{visitSafety.overallLabel}</span>
        </div>
        <div className="v4-bottom-dock__actions">
          {onLeaveVisit ? (
            <Button
              onClick={requestLeaveVisit}
              type="button"
              variant="secondary"
            >
              暂存离开
            </Button>
          ) : null}
          {chartingOpen ? (
            <Button
              onClick={() => goToWorkspaceStage("rx")}
              type="button"
              variant="primary"
            >
              前往处方开立
            </Button>
          ) : visitStage === "rx" ? (
            <Button
              onClick={() => setVisitStage("billing")}
              type="button"
              variant="primary"
            >
              前往收费结算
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
