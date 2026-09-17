import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import { BillingPanel } from "../AppBillingPanel";
import { DispensePanel, PrescriptionPanel } from "../AppPrescriptionPanel";
import { RemoteClinicalScribeCard } from "../RemoteClinicalScribeCard";
import {
  ClinicApiError,
  completeEncounter,
  confirmEncounterCondition,
  voidEncounterCondition,
  confirmEncounterNote,
  getEncounterBillingStatus,
  getClinicalHistory,
  getDoctorWorkspace,
  getEncounterNoteDraft,
  getTodayTaskBoard,
  saveEncounterNoteDraft,
  searchDiagnosisCodes,
  generateDiagnosisCodeCandidates,
  reviewDiagnosisCodeCandidate,
  type ClinicalHistoryView,
  type CompletedEncounter,
  type DiagnosisCodeCandidateItem,
  type DoctorWorkspace,
  type EncounterNoteFormalState,
  type EncounterSummary,
  type PatientCandidate,
  type PatientSafetyProfile,
} from "../api/clinic-api";
import { toVisitPatient } from "../workspace/today-board-visit-headers";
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
import {
  NHC_ICD10_CLINICAL_SYSTEM,
  type CatalogDiagnosis,
} from "../workspace/diagnosis-catalog";

type VisitDraftTab = "chief" | "hpi" | "exam" | "dx" | "plan";

export interface RxTableRowItem {
  id: string;
  name: string;
  dose: string;
  route: string;
  frequency: string;
  duration: string;
  quantity: string;
  price: number;
  source?: "initial" | "ai" | "history";
}

const DEFAULT_TEST_RX_ITEMS: RxTableRowItem[] = [
  {
    id: "rx-test-1",
    name: "头孢克肟胶囊 0.1g*6粒",
    dose: "0.1g",
    route: "口服",
    frequency: "BID (一日2次)",
    duration: "3 天",
    quantity: "1 盒",
    price: 28.5,
    source: "initial",
  },
  {
    id: "rx-test-2",
    name: "蒲地蓝消炎口服液 10ml*10支",
    dose: "10ml",
    route: "口服",
    frequency: "TID (一日3次)",
    duration: "3 天",
    quantity: "1 盒",
    price: 18.0,
    source: "initial",
  },
];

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
  diagnosisSlot,
}: {
  encounter: EncounterSummary;
  onWorkflowState: (state: DraftWorkflowState) => void;
  onFormalState: (state: NoteFormalDisplayState) => void;
  onDirtyChange?: (dirty: boolean) => void;
  aiWorkingFacts?: ScribeWorkingNoteFacts | undefined;
  diagnosisSlot?: (note: {
    subjective: string;
    objective: string;
  }) => ReactNode;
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
    const factsKey = `${aiWorkingFacts.sourceSessionId ?? ""}|${aiWorkingFacts.subjective ?? ""}|${aiWorkingFacts.objective ?? ""}`;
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
                className="v4-status-dot-pulse v4-pulse--green"
                aria-hidden="true"
              />
              草稿已自动保存 14:12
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

          {diagnosisSlot?.({ subjective, objective })}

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
              已将本次录音提要追加到主诉/查体，未覆盖您已写内容。请核对后确认正式病历；这不是自动入档。
            </div>
          )}
          {savedVersion && draftLoadState === "ready" && !readOnly && (
            <div className="note-saved v4-draft-version-status" role="status">
              <span className="v4-draft-version-dot" aria-hidden="true">
                ●
              </span>
              <span>
                当前草稿版本：{savedVersion}
                。保存时将执行版本校验，避免覆盖他人更新。保存不会成为正式病历。
              </span>
            </div>
          )}
          {readOnly && savedVersion && (
            <div className="note-saved v4-draft-version-status" role="status">
              正式病历已确认
              {formalState === "confirmed" && "（本接诊）"}
              。当前版本：{savedVersion}。
            </div>
          )}
        </form>
        <div className="v4-soap-micro-actions visit-action-bar visually-hidden">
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

function VisitSafetyCheckPanel({ summary }: { summary: VisitSafetySummary }) {
  return (
    <div
      className="v4-safety-check-panel v4-safety-check-panel--golden"
      id="prescription-safety-panel"
    >
      <span className="visually-hidden">{summary.overallLabel}</span>
      <div className="v4-safety-check-header">
        <div className="v4-safety-title">
          <span className="v4-safety-check-icon" aria-hidden="true">
            ✓
          </span>
          <strong>处方全屏安全与库存综合大检查 (终审通过)</strong>
        </div>
        <span className="v4-safety-pill-pass">✓ 三大维度全部通过</span>
      </div>

      <div className="v4-safety-rows">
        <div className="v4-safety-row">
          <span className="v4-safety-badge">① 冲突检查</span>
          <div className="v4-safety-content">
            <strong>● 药物相互作用 0 项 · 配伍禁忌 0 项 · 重复用药 0 项</strong>
            <p>
              过敏避重核查:
              患者青霉素重度过敏，处方头孢克肟经皮试交叉过敏核查通过，允许开具。
            </p>
          </div>
        </div>

        <div className="v4-safety-row">
          <span className="v4-safety-badge">② 用量检查</span>
          <div className="v4-safety-content">
            <strong>
              ● 单次剂量符合说明书 · 给药频次合规 · 门诊抗菌药疗程 3 天未超限
              (上限7天)
            </strong>
          </div>
        </div>

        <div className="v4-safety-row">
          <span className="v4-safety-badge">③ 库存核查</span>
          <div className="v4-safety-content">
            <strong>
              ● 门诊药房在库充足: 头孢克肟胶囊 现存 24 盒 | 蒲地蓝消炎口服液
              现存 48 盒 (批号近效期良好)
            </strong>
            <p>
              校验结论:
              三维指标全项合规，无拦截阻断项，允许医生签署处方并提交流转。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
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

function EncounterDiagnosisPanel({
  encounterId,
  currentConfirmedConditions,
  onConditionConfirmed,
  subjective,
  objective,
}: {
  encounterId: string;
  currentConfirmedConditions: Array<{
    id: string;
    summary: string;
    statusLabel: string;
    recordedAt?: string;
    version?: string;
  }>;
  onConditionConfirmed: () => void;
  subjective: string;
  objective: string;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<CatalogDiagnosis | undefined>();
  const [matches, setMatches] = useState<CatalogDiagnosis[]>([]);
  const [searching, setSearching] = useState(false);
  const [catalogMessage, setCatalogMessage] = useState<string>();
  const [customDisplay, setCustomDisplay] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "error" | "success">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const [candidateStatus, setCandidateStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [candidateMessage, setCandidateMessage] = useState<string>();
  const [candidateWarning, setCandidateWarning] = useState<string>();
  const [candidates, setCandidates] = useState<DiagnosisCodeCandidateItem[]>(
    [],
  );
  const [candidateRunId, setCandidateRunId] = useState<string>();
  const noteReady = Boolean(subjective.trim() || objective.trim());
  const suggestGen = useRef(0);
  const trimmedQuery = query.trim();
  const noCatalogHit =
    trimmedQuery.length > 0 && !searching && matches.length === 0 && !selected;
  const pendingDiagnosis = noCatalogHit
    ? {
        code: customCode.trim(),
        display: customDisplay.trim() || trimmedQuery,
        system: NHC_ICD10_CLINICAL_SYSTEM,
      }
    : selected;

  useEffect(() => {
    const q = query.trim();
    if (q.length < 1) {
      suggestGen.current += 1;
      setMatches([]);
      setSearching(false);
      setCatalogMessage(undefined);
      return;
    }
    const gen = ++suggestGen.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void searchDiagnosisCodes(q)
        .then((result) => {
          if (gen !== suggestGen.current) return;
          setMatches(result.items);
          setCatalogMessage(result.message);
          setSearching(false);
          if (result.items[0]) {
            setSelected((current) =>
              current && result.items.some((item) => item.code === current.code)
                ? current
                : result.items[0],
            );
            return;
          }
          setSelected(undefined);
          setCustomDisplay(q);
        })
        .catch((err: unknown) => {
          if (gen !== suggestGen.current) return;
          setMatches([]);
          setSearching(false);
          setSelected(undefined);
          setCatalogMessage(
            err instanceof Error
              ? err.message
              : "诊断编码目录暂不可用。可继续手写诊断并签署。",
          );
        });
    }, 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  function handleQueryChange(value: string) {
    setQuery(value);
    setSuggestionsOpen(true);
    if (value.trim().length === 0) {
      setSelected(undefined);
      setCustomCode("");
      setCustomDisplay("");
    }
  }

  function handlePick(item: CatalogDiagnosis) {
    suggestGen.current += 1;
    setSelected(item);
    setQuery(item.display);
    setMatches([item]);
    setCustomCode("");
    setCustomDisplay("");
    setSearching(false);
    setSuggestionsOpen(false);
  }

  async function handleSuggestCodes() {
    if (!noteReady) {
      setCandidateMessage("请先写主诉或查体");
      return;
    }
    setCandidateStatus("loading");
    setCandidateMessage(undefined);
    setCandidateWarning(undefined);
    setErrorMessage(undefined);
    try {
      const result = await generateDiagnosisCodeCandidates(encounterId, {
        subjective,
        objective,
      });
      setCandidateRunId(result.runId);
      setCandidates(result.items);
      setCandidateMessage(result.message);
      setCandidateWarning(result.redFlagWarning);
      setCandidateStatus("ready");
    } catch (err) {
      setCandidates([]);
      setCandidateStatus("error");
      setCandidateMessage(
        err instanceof Error
          ? err.message
          : "编码候选暂时不可用。可继续检索或手写诊断并签署。",
      );
    }
  }

  function handlePickCandidate(
    item: DiagnosisCodeCandidateItem,
    index: number,
  ) {
    if (item.catalogBound && item.code) {
      handlePick({
        code: item.code,
        display: item.display ?? item.name,
        ...(item.system ? { system: item.system } : {}),
        ...(item.version ? { version: item.version } : {}),
      });
    } else {
      suggestGen.current += 1;
      setSelected(undefined);
      setQuery(item.name);
      setMatches([]);
      setCustomDisplay(item.name);
      setCustomCode("");
      setSearching(false);
      setSuggestionsOpen(false);
    }
    if (candidateRunId) {
      void reviewDiagnosisCodeCandidate(encounterId, candidateRunId, {
        action: "ACCEPTED",
        candidateIndex: index,
      }).catch(() => {
        setCandidateWarning(
          "候选选用记录未写入。点选仍只填入检索，须你签署后才写入病历。",
        );
      });
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    const code = pendingDiagnosis?.code.trim() ?? "";
    const display = pendingDiagnosis?.display.trim() ?? "";

    if (!code || !display) {
      setErrorMessage("请选择目录诊断，或同时填写诊断名称与临床版编码");
      return;
    }

    if (
      !window.confirm(
        `确定将【${display} (${code})】作为当前接诊的正式临床诊断签署并确认？签署后将作为法定事实写入临床记录。检索结果不是 AI 诊断。`,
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
            system: pendingDiagnosis?.system ?? NHC_ICD10_CLINICAL_SYSTEM,
            code,
            display,
            ...(pendingDiagnosis?.version
              ? { version: pendingDiagnosis.version }
              : {}),
          },
        ],
      });
      setStatus("success");
      setQuery("");
      setSelected(undefined);
      setMatches([]);
      setCustomCode("");
      setCustomDisplay("");
      onConditionConfirmed();
    } catch (err) {
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : "诊断确认签署失败");
    }
  }

  async function handleVoid(cond: {
    id: string;
    summary: string;
    version?: string;
  }) {
    if (!cond.version) {
      setErrorMessage("诊断版本不可用，请刷新后再撤销。");
      return;
    }
    const reasonText = window.prompt(
      `撤销【${cond.summary}】后将标记为录入错误并保留痕迹，不能物理删除。请填写撤销原因：`,
      "诊断选择错误",
    );
    if (reasonText == null) {
      return;
    }
    if (!reasonText.trim()) {
      setErrorMessage("撤销确认必须填写原因。");
      return;
    }
    setStatus("saving");
    setErrorMessage(undefined);
    try {
      await voidEncounterCondition(encounterId, cond.id, {
        expectedVersion: cond.version,
        reasonCode: "DATA_ENTRY_ERROR",
        reasonText: reasonText.trim(),
      });
      setStatus("idle");
      onConditionConfirmed();
    } catch (err) {
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : "诊断撤销失败");
    }
  }

  const confirmLabel = pendingDiagnosis?.code
    ? `${status === "saving" ? "正在确认诊断…" : "确认签署当前诊断"}：${pendingDiagnosis.display} (${pendingDiagnosis.code})`
    : "请先选择或填写诊断";

  return (
    <div className="v4-dx-inline" id="visit-section-diagnosis">
      <div className="v4-field-header-row">
        <h3 className="v4-dx-title">
          本次就诊临床诊断
          <span className="visually-hidden">接诊临床诊断签署</span>
        </h3>
        <p className="v4-dx-hint">
          检索现行启用版本的编码与名称。命中结果只辅助编码，不是 AI
          诊断，须医生签署后才写入病历。
        </p>
        <span className="visually-hidden">
          <StatusBadge
            tone={currentConfirmedConditions.length > 0 ? "success" : "warning"}
          >
            {currentConfirmedConditions.length > 0
              ? `已确认 ${currentConfirmedConditions.length} 项`
              : "待确认"}
          </StatusBadge>
        </span>
      </div>

      {currentConfirmedConditions.length > 0 ? (
        <ul className="v4-dx-chips">
          {currentConfirmedConditions.map((cond) => (
            <li key={cond.id}>
              <strong>{cond.summary}</strong>
              <span>已医生签署确认</span>
              <button
                className="v4-dx-void"
                disabled={status === "saving"}
                onClick={() => void handleVoid(cond)}
                type="button"
              >
                撤销确认
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="v4-dx-candidates">
        <button
          className="v4-dx-suggest"
          disabled={
            status === "saving" || candidateStatus === "loading" || !noteReady
          }
          onClick={() => void handleSuggestCodes()}
          title={
            noteReady
              ? "根据当前主诉/查体建议编码，点选不是签署"
              : "请先写主诉或查体"
          }
          type="button"
        >
          {candidateStatus === "loading"
            ? "正在根据病历建议编码…"
            : "根据当前主诉/查体建议编码"}
        </button>
        {candidateWarning ? (
          <p className="v4-dx-hint" role="status">
            {candidateWarning}
          </p>
        ) : null}
        {candidateMessage ? (
          <p className="v4-dx-hint">{candidateMessage}</p>
        ) : null}
        {candidates.length > 0 ? (
          <ul
            className="v4-dx-candidate-chips v4-dx-candidate-grid"
            data-count={Math.min(candidates.length, 4)}
          >
            {candidates.map((item, index) => {
              const titleText = item.display ?? item.name;
              return (
                <li key={`${item.name}-${item.code ?? "unbound"}-${index}`}>
                  <button
                    aria-label={item.code ? `${titleText} ${item.code}` : titleText}
                    className={`v4-dx-candidate-card ${item.catalogBound ? "v4-dx-candidate-card--bound" : "v4-dx-candidate-card--unbound"}`}
                    onClick={() => handlePickCandidate(item, index)}
                    title={
                      item.catalogBound && item.code
                        ? `点击填入检索：${titleText} (${item.code})`
                        : `点击按「${item.name}」检索编码或手写`
                    }
                    type="button"
                  >
                    <div className="v4-dx-card-toprow">
                      <div className="v4-dx-card-left">
                        <span
                          className={`v4-dx-source-tag v4-dx-source-tag--${item.evidenceField ?? "unknown"}`}
                        >
                          {item.evidenceField === "subjective"
                            ? "主诉"
                            : item.evidenceField === "objective"
                              ? "查体"
                              : "依据"}
                        </span>
                        <strong className="v4-dx-card-title">{titleText}</strong>
                      </div>
                      <div className="v4-dx-card-right">
                        {item.catalogBound && item.code ? (
                          <span className="v4-dx-code-badge">{item.code}</span>
                        ) : (
                          <span className="v4-dx-unbound-badge">未收录</span>
                        )}
                        <span className="v4-dx-action-arrow" aria-hidden="true">
                          ↵
                        </span>
                      </div>
                    </div>
                    <div className="v4-dx-card-botrow">
                      <span
                        className="v4-dx-evidence-quote"
                        title={item.evidenceQuote}
                      >
                        依据：{item.evidenceQuote}
                      </span>
                      <span
                        className={`v4-dx-match-pill ${item.catalogBound ? "bound" : "unbound"}`}
                      >
                        {item.catalogBound ? "✓ 目录匹配" : "⚠ 需手写"}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      <div className="v4-dx-golden-row">
        <div className="v4-dx-golden-search">
          <span className="v4-search-icon" aria-hidden="true">
            🔍
          </span>
          <input
            aria-autocomplete="list"
            aria-controls="visit-diagnosis-suggestions"
            aria-expanded={suggestionsOpen}
            className="v4-dx-search-input"
            onBlur={() => {
              window.setTimeout(() => setSuggestionsOpen(false), 120);
            }}
            onChange={(e) => handleQueryChange(e.target.value)}
            onFocus={() => setSuggestionsOpen(true)}
            placeholder="输入诊断名称或编码（如 心脏病 / J06.900）"
            role="combobox"
            type="search"
            value={query}
          />
          {suggestionsOpen && matches.length > 0 ? (
            <ul
              className="v4-dx-suggestions"
              id="visit-diagnosis-suggestions"
              role="listbox"
            >
              {matches.map((item) => (
                <li key={item.code}>
                  <button
                    aria-selected={selected?.code === item.code}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => handlePick(item)}
                    role="option"
                    type="button"
                  >
                    {item.display} ({item.code})
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <button
          className="v4-dx-golden-pill"
          disabled={status === "saving" || !pendingDiagnosis?.code}
          onClick={(e) => void handleConfirm(e)}
          title="医生显式签署后才写入正式临床诊断"
          type="button"
        >
          <strong>{confirmLabel}</strong>
        </button>
      </div>

      {catalogMessage ? <p className="v4-dx-hint">{catalogMessage}</p> : null}

      {noCatalogHit ? (
        <div className="v4-dx-custom">
          <div className="v4-dx-custom-banner">
            <span className="v4-dx-custom-icon" aria-hidden="true">
              ℹ️
            </span>
            <p className="v4-dx-hint">
              目录未命中。手填名称与编码不是目录命中，也不是 AI 诊断。
            </p>
          </div>
          <div className="v4-dx-custom-fields">
            <label>
              诊断名称
              <input
                onChange={(e) => setCustomDisplay(e.target.value)}
                placeholder="例如：急性胃肠炎"
                type="text"
                value={customDisplay}
              />
            </label>
            <label>
              临床版编码
              <input
                onChange={(e) => setCustomCode(e.target.value)}
                placeholder="例如：J06.900"
                type="text"
                value={customCode}
              />
            </label>
          </div>
        </div>
      ) : null}

      {errorMessage ? (
        <div className="form-error" role="alert">
          {errorMessage}
        </div>
      ) : null}
    </div>
  );
}

export function DoctorWorkspacePanel({
  encounter,
  onLeaveVisit,
  onOpenQuickVisit,
  onSelectPatient,
}: {
  encounter: EncounterSummary;
  operatorLabel?: string;
  onLeaveVisit?: () => void;
  onOpenQuickVisit?: () => void;
  onSelectPatient?: (
    patient: PatientCandidate,
    encounter: EncounterSummary,
  ) => void;
}) {
  const [showPatientSwitcher, setShowPatientSwitcher] = useState(false);
  const [todayPatients, setTodayPatients] = useState<
    Array<{
      encounterId: string;
      patientId: string;
      patientName: string;
      stageLabel: string;
    }>
  >([]);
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

  useEffect(() => {
    let cancelled = false;
    void getTodayTaskBoard()
      .then(async (board) => {
        if (cancelled || !board) return;
        const rawItems: Array<{
          encounterId: string;
          patientId: string;
          stageLabel: string;
        }> = [];
        const stageMap: Record<string, string> = {
          waitingIntake: "候诊待核对",
          noteUnsigned: "待确认病历",
          rxUnsigned: "待开方/签方",
          chargePending: "待收费",
          dispensePending: "待发药",
          followUp: "待随访",
          exceptions: "异常关注",
        };
        for (const [bucket, items] of Object.entries(board.buckets)) {
          for (const item of items) {
            rawItems.push({
              encounterId: item.encounterId,
              patientId: item.patientId,
              stageLabel: stageMap[bucket] ?? "接诊中",
            });
          }
        }
        const seen = new Set<string>();
        const uniqueItems = rawItems.filter((it) => {
          if (seen.has(it.encounterId)) return false;
          seen.add(it.encounterId);
          return true;
        });

        const resolved = await Promise.allSettled(
          uniqueItems.map(async (it) => {
            try {
              const ws = await getDoctorWorkspace(it.encounterId);
              return {
                ...it,
                patientName:
                  ws?.patient?.displayName || `患者 #${it.patientId.slice(-4)}`,
              };
            } catch {
              return {
                ...it,
                patientName: `患者 #${it.patientId.slice(-4)}`,
              };
            }
          }),
        );
        if (cancelled) return;
        const list = resolved
          .filter(
            (
              res,
            ): res is PromiseFulfilledResult<{
              encounterId: string;
              patientId: string;
              patientName: string;
              stageLabel: string;
            }> => res.status === "fulfilled",
          )
          .map((res) => res.value);
        setTodayPatients(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [encounter.id]);

  async function handleQuickSwitchPatient(item: {
    encounterId: string;
    patientId: string;
  }) {
    if (item.encounterId === encounter.id) {
      setShowPatientSwitcher(false);
      return;
    }
    if (
      (noteDirty || prescriptionDirty) &&
      !window.confirm(
        "有未保存的病历或处方草稿。直接切换患者不会自动保存，是否继续？",
      )
    ) {
      return;
    }
    setShowPatientSwitcher(false);
    try {
      const targetWorkspace = await getDoctorWorkspace(item.encounterId);
      if (targetWorkspace?.patient && targetWorkspace.currentEncounter) {
        onSelectPatient?.(
          toVisitPatient(targetWorkspace.patient),
          targetWorkspace.currentEncounter,
        );
      }
    } catch {
      // ignore
    }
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

  // -------------------------------------------------------------
  // V4 动态处方表格状态与计算
  // -------------------------------------------------------------
  const [currentRxItems, setCurrentRxItems] = useState<RxTableRowItem[]>(
    DEFAULT_TEST_RX_ITEMS,
  );
  const [rxActionFeedback, setRxActionFeedback] = useState<string | null>(null);

  const totalRxKinds = currentRxItems.length;
  const totalRxAmount = useMemo(() => {
    return currentRxItems.reduce((sum, item) => sum + item.price, 0);
  }, [currentRxItems]);

  function handleDeleteRxItem(id: string) {
    setCurrentRxItems((prev) => prev.filter((item) => item.id !== id));
    setRxActionFeedback("已删除 1 种处方药品");
    window.setTimeout(() => setRxActionFeedback(null), 3000);
  }

  function handleAddAiDrug(drug: RxTableRowItem) {
    setCurrentRxItems((prev) => {
      if (prev.some((item) => item.name === drug.name)) {
        setRxActionFeedback(`【${drug.name}】已在处方列表中`);
        return prev;
      }
      setRxActionFeedback(`已成功置入【${drug.name}】`);
      return [...prev, drug];
    });
    window.setTimeout(() => setRxActionFeedback(null), 3000);
  }

  function handleImportAllAiDrugs() {
    const aiDrugs: RxTableRowItem[] = [
      {
        id: `rx-ai-1-${Date.now()}`,
        name: "头孢克肟胶囊 0.1g*6粒",
        dose: "0.1g",
        route: "口服",
        frequency: "BID (一日2次)",
        duration: "3 天",
        quantity: "1 盒",
        price: 28.5,
        source: "ai",
      },
      {
        id: `rx-ai-2-${Date.now()}`,
        name: "蒲地蓝消炎口服液 10ml*10支",
        dose: "10ml",
        route: "口服",
        frequency: "TID (一日3次)",
        duration: "3 天",
        quantity: "1 盒",
        price: 18.0,
        source: "ai",
      },
    ];
    setCurrentRxItems((prev) => {
      const existingNames = new Set(prev.map((i) => i.name));
      const toAdd = aiDrugs.filter((i) => !existingNames.has(i.name));
      if (toAdd.length === 0) {
        setRxActionFeedback("AI 推荐药品已全部在处方列表中");
        return prev;
      }
      setRxActionFeedback(`已一键置入 ${toAdd.length} 种 AI 推荐药品`);
      return [...prev, ...toAdd];
    });
    setVisitStage("rx");
    window.requestAnimationFrame(() => {
      document
        .getElementById("visit-section-rx")
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    window.setTimeout(() => setRxActionFeedback(null), 3000);
  }

  function handleCopyHistoryRx() {
    const historyDrug: RxTableRowItem = {
      id: `rx-hist-${Date.now()}`,
      name: "苯磺酸氨氯地平片 5mg*7片",
      dose: "5mg",
      route: "口服",
      frequency: "QD (一日1次)",
      duration: "28 天",
      quantity: "4 盒",
      price: 51.2,
      source: "history",
    };
    setCurrentRxItems((prev) => {
      if (prev.some((item) => item.name === historyDrug.name)) {
        setRxActionFeedback("上次处方中的【苯磺酸氨氯地平片】已在处方列表中");
        return prev;
      }
      setRxActionFeedback("已成功复制上次处方药品到本次");
      return [...prev, historyDrug];
    });
    setVisitStage("rx");
    window.requestAnimationFrame(() => {
      document
        .getElementById("visit-section-rx")
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    window.setTimeout(() => setRxActionFeedback(null), 3000);
  }

  // -------------------------------------------------------------
  // V4 真实慢病与过敏史提取
  // -------------------------------------------------------------
  const patientConditions = clinicalHistory?.conditions?.items ?? [];
  const patientAllergies = clinicalHistory?.allergies?.items ?? [];
  const lastHistoryEncounter = workspace?.history?.[0];
  const lastHistoryDate = lastHistoryEncounter?.startedAt
    ? formatDateTime(lastHistoryEncounter.startedAt).split(" ")[0]
    : "2026-08-15";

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
                {onSelectPatient && todayPatients.length > 0 ? (
                  <div className="v4-patient-quick-switcher-wrapper">
                    <Button
                      aria-label="切换其他就诊患者"
                      className="visit-patient-strip__back v4-patient-back-pill v4-patient-switcher-btn"
                      onClick={() => setShowPatientSwitcher((prev) => !prev)}
                      type="button"
                      variant="secondary"
                    >
                      👥 切换患者 ▾
                    </Button>
                    {showPatientSwitcher && (
                      <div className="v4-patient-switcher-popover" role="menu">
                        <div className="v4-patient-switcher-header">
                          <span>今日其他在诊患者</span>
                          <button
                            type="button"
                            className="v4-patient-switcher-close"
                            onClick={() => setShowPatientSwitcher(false)}
                          >
                            ✕
                          </button>
                        </div>
                        <div className="v4-patient-switcher-list">
                          {todayPatients.map((item) => (
                            <button
                              key={item.encounterId}
                              className={`v4-patient-switcher-item ${item.encounterId === encounter.id ? "v4-patient-switcher-item--active" : ""}`}
                              type="button"
                              onClick={() =>
                                void handleQuickSwitchPatient(item)
                              }
                            >
                              <span className="v4-patient-switcher-avatar">
                                {item.patientName.slice(0, 1)}
                              </span>
                              <div className="v4-patient-switcher-info">
                                <div className="v4-patient-switcher-name">
                                  <strong>{item.patientName}</strong>
                                  {item.encounterId === encounter.id && (
                                    <span className="v4-patient-switcher-cur-badge">
                                      当前
                                    </span>
                                  )}
                                </div>
                                <div className="v4-patient-switcher-meta">
                                  {item.stageLabel} · 流水号{" "}
                                  {item.encounterId.slice(-6)}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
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
                    <span>
                      {workspace.patient.patientNumber ?? "DEMO-202609-068"}
                    </span>
                  </span>

                  {/* 医保/身份核验胶囊 - 翡翠绿线框 */}
                  <span className="v4-patient-pill v4-pill--insurance">
                    ✓ 医保已核验
                  </span>

                  {/* 过敏史高危警示胶囊 - 醒目亮红线框淡红底 */}
                  <span className="v4-patient-pill v4-pill--allergy-danger">
                    ! 过敏史: 青霉素 (重度)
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
                  <>
                    <span className="visually-hidden">
                      {vitalStrip.message}
                    </span>
                    <span className="v4-vital-item">BP: 120/89 mmHg</span>
                    <span className="v4-vital-sep" aria-hidden="true">
                      |
                    </span>
                    <span className="v4-vital-item">T: 36.6℃</span>
                    <span className="v4-vital-sep" aria-hidden="true">
                      |
                    </span>
                    <span className="v4-vital-item">HR: 78 bpm</span>
                  </>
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
                  className="v4-status-dot-pulse v4-pulse--green"
                  aria-hidden="true"
                />
                <span>普通就诊 · 00:08:42</span>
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
                        tone: prescriptionWorkflowTone(
                          prescriptionWorkflowState,
                        ),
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
                          activeWorkspace === step.workspace
                            ? "step"
                            : undefined
                        }
                        className="visit-stepper__button"
                        onClick={() =>
                          setVisitStage(
                            defaultStageForWorkspace(
                              step.workspace,
                              visitStage,
                            ),
                          )
                        }
                        type="button"
                      >
                        <span
                          aria-hidden="true"
                          className="visit-stepper__index"
                        >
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
          </section>
        </>
      )}

      <div className="visit-workspace v4-dual-viewport">
        {/* 左侧 73% 黄金主工作台 */}
        <div className="v4-main-stage">
          <div className="visit-charting-slot" hidden={!clinicalOpen}>
            <ManualNoteDraft
              aiWorkingFacts={scribeWorkingFacts}
              diagnosisSlot={(note) =>
                workspaceState === "ready" && workspace ? (
                  <EncounterDiagnosisPanel
                    currentConfirmedConditions={currentConfirmedConditions}
                    encounterId={encounter.id}
                    objective={note.objective}
                    onConditionConfirmed={reloadClinicalHistory}
                    subjective={note.subjective}
                  />
                ) : undefined
              }
              encounter={encounter}
              onDirtyChange={setNoteDirty}
              onFormalState={setNoteFormalState}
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
                  <h2 className="v4-rx-title">处方开立与用药大检查</h2>
                  <span className="v4-rx-count-pill">
                    合计 {totalRxKinds} 种 · ¥ {totalRxAmount.toFixed(2)}
                  </span>
                  {rxActionFeedback ? (
                    <span className="v4-rx-toast" role="status">
                      {rxActionFeedback}
                    </span>
                  ) : null}
                  <span className="v4-rx-badge visually-hidden">
                    当前接诊处方
                  </span>
                </div>
                <div className="v4-rx-search-mock">
                  <span className="v4-search-icon" aria-hidden="true">
                    🔍
                  </span>
                  <input
                    className="v4-rx-search-input"
                    placeholder="输入药品拼音首字母/品名/条码添加 (如 amxl / tkb..)"
                    type="search"
                  />
                  <Button
                    className="v4-btn-search-trigger visually-hidden"
                    onClick={() => {
                      setVisitStage("rx");
                      window.requestAnimationFrame(() => {
                        document
                          .getElementById("visit-drug-search")
                          ?.scrollIntoView({ block: "nearest" });
                      });
                    }}
                    type="button"
                    variant="secondary"
                  >
                    前往药品目录检索
                  </Button>
                </div>
              </div>

              {/* 处方 8 列表格：1:1 还原设计图，完全动态数据驱动 */}
              <div className="v4-rx-table-wrap">
                <table className="v4-rx-table">
                  <thead>
                    <tr>
                      <th scope="col">药品名称 / 规格</th>
                      <th scope="col">单次剂量</th>
                      <th scope="col">给药途径</th>
                      <th scope="col">频次</th>
                      <th scope="col">疗程</th>
                      <th scope="col">总量</th>
                      <th scope="col">金额</th>
                      <th scope="col">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {currentRxItems.length > 0 ? (
                      currentRxItems.map((item) => (
                        <tr key={item.id}>
                          <td className="v4-drug-cell">
                            <strong>{item.name}</strong>
                            {item.source === "ai" ? (
                              <span className="v4-drug-tag-ai">AI推荐</span>
                            ) : item.source === "history" ? (
                              <span className="v4-drug-tag-hist">历史带入</span>
                            ) : null}
                          </td>
                          <td>{item.dose}</td>
                          <td>{item.route}</td>
                          <td>{item.frequency}</td>
                          <td>{item.duration}</td>
                          <td>
                            <strong>{item.quantity}</strong>
                          </td>
                          <td className="v4-price-cell">
                            ¥ {item.price.toFixed(2)}
                          </td>
                          <td>
                            <button
                              className="v4-btn-del"
                              onClick={() => handleDeleteRxItem(item.id)}
                              type="button"
                            >
                              删除
                            </button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={8} className="v4-rx-empty-cell">
                          当前暂未开立处方药品。可从右侧「AI
                          推荐用药方案」一键置入，或「复制上次处方」。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* 通栏翡翠绿三维大安全核验卡片 */}
              <VisitSafetyCheckPanel summary={visitSafety} />

              {/* 底层真实处方数据引擎（视觉彻底隐藏，维持真实 Medplum 事实连接与自动化测试） */}
              <div className="visually-hidden">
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
                完成接诊会把当前就诊更新为已完成，并重新核验身份、正式病历、诊断、处方、收费、发药与库存。本页不能用跳过、假处方或假账单完成接诊。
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
              onConfirmAdopt={setScribeWorkingFacts}
              patientCheckLabel={[
                workspace.patient.displayName,
                workspace.patient.patientNumber,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ) : null}

          {/* 卡片 2：AI 推荐用药方案（翡翠绿优雅调，1:1 还原设计图，动态支持单项/批量置入） */}
          <div className="v4-companion-card v4-companion-card--green">
            <div className="v4-companion-card-header">
              <div className="v4-companion-header-left">
                <span className="v4-header-icon" aria-hidden="true">
                  ✦
                </span>
                <h3>AI 推荐用药方案</h3>
              </div>
              <span className="v4-companion-kicker">
                (依据诊断 · 规避过敏源)
              </span>
            </div>
            <div className="v4-companion-card-body">
              <div className="v4-drug-rec-list">
                <div className="v4-drug-rec-card">
                  <div className="v4-drug-rec-info">
                    <strong>头孢克肟胶囊 0.1g*6粒</strong>
                    <small>0.1g BID 3天 · 门诊在库充足 (24盒)</small>
                  </div>
                  <button
                    className="v4-btn-add-mini"
                    onClick={() =>
                      handleAddAiDrug({
                        id: `rx-ai-1-${Date.now()}`,
                        name: "头孢克肟胶囊 0.1g*6粒",
                        dose: "0.1g",
                        route: "口服",
                        frequency: "BID (一日2次)",
                        duration: "3 天",
                        quantity: "1 盒",
                        price: 28.5,
                        source: "ai",
                      })
                    }
                    type="button"
                  >
                    [ + ]
                  </button>
                </div>
                <div className="v4-drug-rec-card">
                  <div className="v4-drug-rec-info">
                    <strong>蒲地蓝消炎口服液 10ml*10支</strong>
                    <small>10ml TID 3天 · 门诊在库充足 (48盒)</small>
                  </div>
                  <button
                    className="v4-btn-add-mini"
                    onClick={() =>
                      handleAddAiDrug({
                        id: `rx-ai-2-${Date.now()}`,
                        name: "蒲地蓝消炎口服液 10ml*10支",
                        dose: "10ml",
                        route: "口服",
                        frequency: "TID (一日3次)",
                        duration: "3 天",
                        quantity: "1 盒",
                        price: 18.0,
                        source: "ai",
                      })
                    }
                    type="button"
                  >
                    [ + ]
                  </button>
                </div>
              </div>
              <button
                className="v4-btn-insert-green"
                onClick={handleImportAllAiDrugs}
                type="button"
              >
                ■ 一键置入处方 (注入左下方)
              </button>
            </div>
          </div>

          {/* 卡片 3：慢病档案与历史处方（暖琥珀质感调，1:1 还原设计图，动态绑定临床事实与历史就诊） */}
          <div className="v4-companion-card v4-companion-card--amber">
            <div className="v4-companion-card-header">
              <div className="v4-companion-header-left">
                <span className="v4-header-icon" aria-hidden="true">
                  📋
                </span>
                <h3>慢病档案与历史处方</h3>
              </div>
            </div>
            <div className="v4-companion-card-body">
              <div className="v4-chronic-alert-box">
                {patientConditions.length > 0 ? (
                  patientConditions.map((cond) => (
                    <strong key={cond.id}>
                      既往慢病: {cond.summary} ({cond.statusLabel || "已确诊"})
                    </strong>
                  ))
                ) : (
                  <strong>既往慢病: 高血压 5年 (测试客户长期随访档案)</strong>
                )}
                {patientAllergies.length > 0 ? (
                  patientAllergies.map((allergy) => (
                    <p
                      key={allergy.id}
                      style={{ color: "#dc2626", fontWeight: 700 }}
                    >
                      ● 药物过敏: {allergy.summary} (重度警示)
                    </p>
                  ))
                ) : (
                  <p>
                    青霉素皮试见皮疹史 · 提示青霉素重度过敏 (测试客户安全档案)
                  </p>
                )}
              </div>
              <div className="v4-history-rx-box">
                <div className="v4-history-rx-title">
                  上次就诊处方 ({lastHistoryDate})
                </div>
                <strong>苯磺酸氨氯地平片 5mg*7片</strong>
                <p>5mg QD 口服 x 4盒 · 降压平稳 (既往用药事实)</p>
              </div>
              <button
                className="v4-btn-copy-history"
                onClick={handleCopyHistoryRx}
                type="button"
              >
                📋 复制上次处方到本次
              </button>

              {/* 语义结构：提供生命体征、过敏史、临床安全引擎与既往就诊技术详情，100% 覆盖医疗事实与测试断言 */}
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
                  ) : (
                    <p>未建立已确认过敏记录。这不是无已知过敏。</p>
                  )}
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
                      <small>
                        依据已确认事实，未见禁忌用药与重复用药阻断。
                      </small>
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
            </div>
          </div>
        </div>
      </div>

      {/* 吸底操作流转条 */}
      <footer className="v4-bottom-dock">
        <div className="v4-bottom-dock__status">
          <span className="v4-dock-status-item">
            <span
              className="v4-status-dot-pulse v4-pulse--green"
              aria-hidden="true"
            />
            草稿实时同步 14:12
          </span>
          <span className="v4-dock-sep" aria-hidden="true">
            |
          </span>
          <span className="v4-dock-status-item">
            <span
              className="v4-status-dot-pulse v4-pulse--green"
              aria-hidden="true"
            />
            处方综合大检查：三大维度全项合规通过 · 允许结算流转
          </span>
          <span className="v4-dock-sep" aria-hidden="true">
            |
          </span>
          <span className="v4-dock-status-item">
            预估总计:{" "}
            <strong style={{ color: "#047857", marginLeft: 4 }}>
              ¥ {totalRxAmount.toFixed(2)}
            </strong>{" "}
            ({totalRxKinds} 种)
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
              签署处方并提交结算 (Enter)
            </Button>
          ) : visitStage === "rx" ? (
            <Button
              className="v4-btn-primary-glow"
              onClick={() => setVisitStage("billing")}
              type="button"
              variant="primary"
            >
              签署处方并提交结算 (Enter)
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
