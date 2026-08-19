import { useEffect, useRef, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  ClinicApiError,
  getDiagnosisDraft,
  getDoctorWorkspace,
  getEncounterNoteDraft,
  registerPatient,
  saveDiagnosisDraft,
  saveEncounterNoteDraft,
  searchPatients,
  startEncounter,
  type DoctorWorkspace,
  type EncounterSummary,
  type PatientCandidate,
  type PatientRegistrationInput,
} from "./api/clinic-api";

type ClinicalReadiness = "checking" | "ready" | "unconfigured" | "unavailable";
type DraftWorkflowState =
  "loading" | "loaded" | "unsaved" | "saved" | "version-conflict" | "error";

interface ReadinessPayload {
  status?: "ok" | "not_ready";
  checks?: { clinicalPlatform?: "ok" | "unconfigured" | "unavailable" };
}

const navigation = [
  "首页",
  "患者",
  "接诊",
  "药品库存",
  "收支",
  "知识库",
] as const;

const metrics = [
  { label: "今日患者", value: "0 人" },
  { label: "今日收入", value: "¥0.00" },
  { label: "今日支出", value: "¥0.00" },
  { label: "待收款", value: "¥0.00" },
] as const;

function useClinicalReadiness(): ClinicalReadiness {
  const [state, setState] = useState<ClinicalReadiness>("checking");

  useEffect(() => {
    const controller = new AbortController();

    async function checkHealth() {
      try {
        const response = await fetch("/api/health/ready", {
          signal: controller.signal,
        });
        const payload = (await response.json()) as ReadinessPayload;
        if (response.ok && payload.status === "ok") {
          setState("ready");
        } else if (payload.checks?.clinicalPlatform === "unconfigured") {
          setState("unconfigured");
        } else {
          setState("unavailable");
        }
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setState("unavailable");
        }
      }
    }

    void checkHealth();
    return () => controller.abort();
  }, []);

  return state;
}

function FoundationStatus({ state }: { state: ClinicalReadiness }) {
  if (state === "ready") {
    return <StatusBadge tone="success">● 临床平台就绪</StatusBadge>;
  }

  if (state === "unconfigured") {
    return <StatusBadge tone="warning">○ 临床平台未配置</StatusBadge>;
  }

  if (state === "unavailable") {
    return <StatusBadge tone="danger">● 临床平台不可用</StatusBadge>;
  }

  return <StatusBadge tone="neutral">○ 正在检查临床平台</StatusBadge>;
}

function genderLabel(gender: PatientCandidate["gender"]): string {
  return (
    {
      male: "男",
      female: "女",
      other: "其他",
      unknown: "未知",
    } as const
  )[gender ?? "unknown"];
}

function errorMessage(error: unknown): string {
  if (error instanceof ClinicApiError || error instanceof Error) {
    return error.message;
  }
  return "操作未完成，请稍后重试。";
}

function getStableKey(
  keys: Map<string, string>,
  operation: string,
  identity: string,
): string {
  const existing = keys.get(identity);
  if (existing) return existing;
  const key = `${operation}-${crypto.randomUUID()}`;
  keys.set(identity, key);
  return key;
}

function ManualNoteDraft({
  encounter,
  onWorkflowState,
}: {
  encounter: EncounterSummary;
  onWorkflowState: (state: DraftWorkflowState) => void;
}) {
  const [subjective, setSubjective] = useState("");
  const [objective, setObjective] = useState("");
  const [assessment, setAssessment] = useState("");
  const [plan, setPlan] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  const [savedVersion, setSavedVersion] = useState<number>();
  const [draftLoadState, setDraftLoadState] = useState<
    "loading" | "ready" | "failed"
  >("loading");
  const idempotencyKeys = useRef(new Map<string, string>());

  useEffect(() => {
    let active = true;
    setDraftLoadState("loading");
    setError(undefined);
    setSavedVersion(undefined);
    onWorkflowState("loading");

    void getEncounterNoteDraft(encounter.id)
      .then((draft) => {
        if (!active) return;
        setSubjective(draft?.subjective ?? "");
        setObjective(draft?.objective ?? "");
        setAssessment(draft?.assessment ?? "");
        setPlan(draft?.plan ?? "");
        setSavedVersion(draft?.version);
        setDraftLoadState("ready");
        onWorkflowState(draft ? "saved" : "loaded");
      })
      .catch((requestError) => {
        if (!active) return;
        setError(`未能恢复当前接诊草稿：${errorMessage(requestError)}`);
        setDraftLoadState("failed");
        onWorkflowState("error");
      });

    return () => {
      active = false;
    };
  }, [encounter.id, onWorkflowState]);

  const hasContent = Boolean(
    subjective.trim() || objective.trim() || assessment.trim() || plan.trim(),
  );

  async function saveDraft(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draftLoadState !== "ready") {
      setError("请先成功恢复当前接诊草稿，再进行保存以避免覆盖既有版本。");
      return;
    }
    if (!hasContent) {
      setError("至少填写一个病历段落后才能保存草稿。 ");
      return;
    }

    setWorking(true);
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
      setSavedVersion(note.version);
      onWorkflowState("saved");
    } catch (requestError) {
      setError(errorMessage(requestError));
      onWorkflowState(
        requestError instanceof ClinicApiError &&
          requestError.code === "NOTE_VERSION_CONFLICT"
          ? "version-conflict"
          : "error",
      );
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="manual-note" aria-labelledby="manual-note-title">
      <div className="manual-note__header">
        <div>
          <p className="eyebrow">Manual documentation</p>
          <h2 id="manual-note-title">手工病历（草稿）</h2>
        </div>
        <StatusBadge tone="neutral">仅草稿 · 医生签署未启用</StatusBadge>
      </div>
      <p className="manual-note__guidance">
        仅记录医护人员手工输入内容。保存前服务端会校验当前
        Encounter、诊所范围、临床角色和审计存储；任一控制未配置时，系统会拒绝保存而不会降级落地。
      </p>
      <form className="manual-note__form" onSubmit={saveDraft}>
        <label>
          主诉与现病史
          <textarea
            disabled={draftLoadState !== "ready"}
            name="subjective"
            onChange={(event) => {
              setSubjective(event.target.value);
              onWorkflowState("unsaved");
            }}
            placeholder="由医护人员手工记录"
            rows={4}
            value={subjective}
          />
        </label>
        <label>
          客观检查
          <textarea
            disabled={draftLoadState !== "ready"}
            name="objective"
            onChange={(event) => {
              setObjective(event.target.value);
              onWorkflowState("unsaved");
            }}
            rows={3}
            value={objective}
          />
        </label>
        <label>
          临床评估
          <textarea
            disabled={draftLoadState !== "ready"}
            name="assessment"
            onChange={(event) => {
              setAssessment(event.target.value);
              onWorkflowState("unsaved");
            }}
            rows={3}
            value={assessment}
          />
        </label>
        <label>
          处置计划
          <textarea
            disabled={draftLoadState !== "ready"}
            name="plan"
            onChange={(event) => {
              setPlan(event.target.value);
              onWorkflowState("unsaved");
            }}
            rows={3}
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
        {savedVersion && draftLoadState === "ready" && (
          <div className="note-saved" role="status">
            当前草稿版本：{savedVersion}
            。保存时将执行版本校验，避免覆盖他人更新。
          </div>
        )}
        <div className="manual-note__actions">
          <Button
            disabled={working || draftLoadState !== "ready" || !hasContent}
            type="submit"
            variant="primary"
          >
            {working ? "正在保存草稿…" : "保存病历草稿"}
          </Button>
          <span>签署、补正、作废和 AI 辅助均不在当前切片范围内。</span>
        </div>
      </form>
    </section>
  );
}

function DiagnosisDraft({
  encounter,
  onWorkflowState,
}: {
  encounter: EncounterSummary;
  onWorkflowState: (state: DraftWorkflowState) => void;
}) {
  const [display, setDisplay] = useState("");
  const [code, setCode] = useState("");
  const [codingSystem, setCodingSystem] = useState("");
  const [comment, setComment] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  const [savedVersion, setSavedVersion] = useState<number>();
  const [draftLoadState, setDraftLoadState] = useState<
    "loading" | "ready" | "failed"
  >("loading");
  const [confirmationMessage, setConfirmationMessage] = useState(
    "Formal diagnosis confirmation is not available in the current environment.",
  );
  const idempotencyKeys = useRef(new Map<string, string>());

  useEffect(() => {
    let active = true;
    setDisplay("");
    setCode("");
    setCodingSystem("");
    setComment("");
    setSavedVersion(undefined);
    setError(undefined);
    setDraftLoadState("loading");
    onWorkflowState("loading");

    void getDiagnosisDraft(encounter.id)
      .then((result) => {
        if (!active) return;
        setDisplay(result.diagnosis?.display ?? "");
        setCode(result.diagnosis?.code ?? "");
        setCodingSystem(result.diagnosis?.codingSystem ?? "");
        setComment(result.diagnosis?.comment ?? "");
        setSavedVersion(result.diagnosis?.version);
        setConfirmationMessage(result.formalConfirmation.message);
        setDraftLoadState("ready");
        onWorkflowState(result.diagnosis ? "saved" : "loaded");
      })
      .catch((requestError) => {
        if (!active) return;
        setError(`未能恢复当前接诊诊断草稿：${errorMessage(requestError)}`);
        setDraftLoadState("failed");
        onWorkflowState("error");
      });

    return () => {
      active = false;
    };
  }, [encounter.id, onWorkflowState]);

  const hasDisplay = Boolean(display.trim());
  const codePairInvalid = Boolean(code.trim()) !== Boolean(codingSystem.trim());
  const codingLabel = code.trim() ? `已编码：${codingSystem.trim()}` : "未编码";

  function markUnsaved() {
    setError(undefined);
    onWorkflowState("unsaved");
  }

  async function saveDraft(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draftLoadState !== "ready") {
      setError("请先成功恢复当前接诊诊断草稿，再进行保存以避免覆盖既有版本。");
      return;
    }
    if (!hasDisplay) {
      setError("填写诊断后才能保存草稿。");
      return;
    }
    if (codePairInvalid) {
      setError("诊断编码和编码系统必须同时填写；未编码诊断请两者均留空。");
      return;
    }

    setWorking(true);
    setError(undefined);
    try {
      const payload = {
        display: display.trim(),
        ...(code.trim() ? { code: code.trim() } : {}),
        ...(codingSystem.trim() ? { codingSystem: codingSystem.trim() } : {}),
        ...(comment.trim() ? { comment: comment.trim() } : {}),
        ...(savedVersion !== undefined
          ? { expectedVersion: savedVersion }
          : {}),
      };
      const result = await saveDiagnosisDraft(
        encounter.id,
        payload,
        getStableKey(
          idempotencyKeys.current,
          "diagnosis-draft",
          `diagnosis-draft:${encounter.id}:${JSON.stringify(payload)}`,
        ),
      );
      setSavedVersion(result.diagnosis.version);
      setConfirmationMessage(result.formalConfirmation.message);
      onWorkflowState("saved");
    } catch (requestError) {
      setError(errorMessage(requestError));
      onWorkflowState(
        requestError instanceof ClinicApiError &&
          requestError.code === "DIAGNOSIS_DRAFT_VERSION_CONFLICT"
          ? "version-conflict"
          : "error",
      );
    } finally {
      setWorking(false);
    }
  }

  return (
    <section
      className="manual-note diagnosis-draft"
      aria-labelledby="diagnosis-draft-title"
    >
      <div className="manual-note__header">
        <div>
          <p className="eyebrow">Diagnosis working draft</p>
          <h2 id="diagnosis-draft-title">诊断（草稿）</h2>
        </div>
        <StatusBadge tone="warning">仅草稿 · 正式确认已阻断</StatusBadge>
      </div>
      <p className="manual-note__guidance">
        当前内容仅保存为当前 Encounter
        的受范围保护工作草稿，不会创建或修改正式诊断事实。未填写可靠编码时，系统明确显示“未编码”，不会虚构
        ICD 或其他术语代码。
      </p>
      <form className="manual-note__form" onSubmit={saveDraft}>
        <label>
          诊断
          <textarea
            disabled={draftLoadState !== "ready"}
            name="diagnosis-display"
            onChange={(event) => {
              setDisplay(event.target.value);
              markUnsaved();
            }}
            placeholder="由医生手工录入诊断草稿"
            rows={3}
            value={display}
          />
        </label>
        <div className="diagnosis-draft__coding-grid">
          <label>
            诊断编码（可选）
            <input
              disabled={draftLoadState !== "ready"}
              name="diagnosis-code"
              onChange={(event) => {
                setCode(event.target.value);
                markUnsaved();
              }}
              value={code}
            />
          </label>
          <label>
            编码系统 URI（可选）
            <input
              disabled={draftLoadState !== "ready"}
              name="diagnosis-coding-system"
              onChange={(event) => {
                setCodingSystem(event.target.value);
                markUnsaved();
              }}
              placeholder="https://example.org/terminology"
              value={codingSystem}
            />
          </label>
        </div>
        <p className="diagnosis-draft__coding-status" role="status">
          编码状态：{codingLabel}
        </p>
        <label>
          诊断备注（可选）
          <textarea
            disabled={draftLoadState !== "ready"}
            name="diagnosis-comment"
            onChange={(event) => {
              setComment(event.target.value);
              markUnsaved();
            }}
            rows={2}
            value={comment}
          />
        </label>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        {draftLoadState === "loading" && (
          <div className="note-saved" role="status">
            正在恢复当前接诊的诊断草稿…
          </div>
        )}
        {savedVersion && draftLoadState === "ready" && (
          <div className="note-saved" role="status">
            当前诊断草稿版本：{savedVersion}
            。保存时将执行版本校验，避免静默覆盖更新。
          </div>
        )}
        <div className="manual-note__actions">
          <Button
            disabled={
              working ||
              draftLoadState !== "ready" ||
              !hasDisplay ||
              codePairInvalid
            }
            type="submit"
            variant="primary"
          >
            {working ? "正在保存诊断草稿…" : "保存诊断草稿"}
          </Button>
          <span>保存结果仅为 Draft，绝不代表已确认诊断。</span>
        </div>
      </form>
      <section
        className="diagnosis-draft__confirmation-gate"
        aria-labelledby="diagnosis-confirmation-title"
      >
        <div>
          <p className="eyebrow">Formal confirmation gate</p>
          <h3 id="diagnosis-confirmation-title">正式诊断确认</h3>
          <p id="diagnosis-confirmation-blocked-message">
            {confirmationMessage}
          </p>
          <p>
            当前缺少已验证 production identity、权威 FHIR Condition
            profile、不可变临床审计与失败/重试语义；不得将 Draft 写成 confirmed
            clinical fact。
          </p>
        </div>
        <Button
          aria-describedby="diagnosis-confirmation-blocked-message"
          disabled
          type="button"
          variant="secondary"
        >
          Confirm Diagnosis
        </Button>
      </section>
    </section>
  );
}

function formatDateTime(value: string | undefined): string {
  if (!value) return "未记录";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? "未记录"
    : new Intl.DateTimeFormat("zh-CN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(parsed);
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
}: {
  encounter: EncounterSummary;
}) {
  const [workspace, setWorkspace] = useState<DoctorWorkspace>();
  const [workspaceState, setWorkspaceState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [workspaceError, setWorkspaceError] = useState<string>();
  const [draftWorkflowState, setDraftWorkflowState] =
    useState<DraftWorkflowState>("loading");
  const [diagnosisWorkflowState, setDiagnosisWorkflowState] =
    useState<DraftWorkflowState>("loading");

  useEffect(() => {
    let active = true;
    setWorkspace(undefined);
    setWorkspaceState("loading");
    setWorkspaceError(undefined);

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

    return () => {
      active = false;
    };
  }, [encounter.id]);

  const taskRows = [
    {
      label: "患者身份确认",
      detail: "未记录；请按接诊流程完成必要核验",
      tone: "warning" as const,
    },
    {
      label: "接诊已开始",
      detail: "已开始（当前 Encounter）",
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
      label: "诊断草稿",
      detail:
        diagnosisWorkflowState === "saved"
          ? "Diagnosis — Draft saved"
          : diagnosisWorkflowState === "loaded"
            ? "Diagnosis — Pending"
            : draftWorkflowLabel(diagnosisWorkflowState),
      tone:
        diagnosisWorkflowState === "saved"
          ? ("success" as const)
          : diagnosisWorkflowState === "version-conflict" ||
              diagnosisWorkflowState === "error"
            ? ("danger" as const)
            : ("neutral" as const),
    },
    {
      label: "诊断确认",
      detail: "Diagnosis confirmation — Blocked",
      tone: "warning" as const,
    },
    {
      label: "正式病历签署",
      detail: "Blocked：尚未满足 FHIR、身份与不可变审计门槛",
      tone: "warning" as const,
    },
    {
      label: "处方、收费、发药与接诊完成",
      detail: "Not available / Pending implementation",
      tone: "neutral" as const,
    },
  ];

  return (
    <section aria-label="医生工作台" className="doctor-workspace">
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
            className="patient-safety-header"
          >
            <div className="patient-safety-header__title">
              <div>
                <p className="eyebrow">Patient Safety Header</p>
                <h2 id="patient-safety-header-title">
                  {workspace.patient.displayName}
                </h2>
              </div>
              <StatusBadge tone="warning">身份确认记录：未记录</StatusBadge>
            </div>
            <dl className="patient-safety-header__details">
              <div>
                <dt>患者标识</dt>
                <dd>{workspace.patient.patientNumber ?? "未记录"}</dd>
              </div>
              <div>
                <dt>性别</dt>
                <dd>{genderLabel(workspace.patient.gender)}</dd>
              </div>
              <div>
                <dt>出生日期 / 年龄</dt>
                <dd>
                  {workspace.patient.birthDate ?? "未记录"} ·{" "}
                  {patientAge(workspace.patient.birthDate)}
                </dd>
              </div>
              <div>
                <dt>当前诊所</dt>
                <dd>{workspace.clinicId}</dd>
              </div>
              <div>
                <dt>当前 Encounter</dt>
                <dd>Encounter/{workspace.currentEncounter.id}</dd>
              </div>
            </dl>
            <p className="patient-safety-header__notice">
              当前数据来自受范围保护的临床来源；身份人工确认目前没有可展示的持久化记录。
            </p>
          </section>

          <section className="workspace-grid">
            <Card title="当前接诊">
              <dl className="workspace-summary">
                <div>
                  <dt>状态</dt>
                  <dd>
                    {encounterStatusLabel(workspace.currentEncounter.status)}
                  </dd>
                </div>
                <div>
                  <dt>开始时间</dt>
                  <dd>
                    {formatDateTime(workspace.currentEncounter.startedAt)}
                  </dd>
                </div>
                <div>
                  <dt>接诊类型</dt>
                  <dd>门诊 Direct Encounter</dd>
                </div>
                <div>
                  <dt>当前操作身份</dt>
                  <dd>未记录</dd>
                </div>
                <div>
                  <dt>病历草稿</dt>
                  <dd>{draftWorkflowLabel(draftWorkflowState)}</dd>
                </div>
                <div>
                  <dt>诊断草稿</dt>
                  <dd>{draftWorkflowLabel(diagnosisWorkflowState)}</dd>
                </div>
              </dl>
            </Card>

            <Card title="诊疗流程状态">
              <ul className="workflow-list">
                {taskRows.map((task) => (
                  <li key={task.label}>
                    <span>{task.label}</span>
                    <StatusBadge tone={task.tone}>{task.detail}</StatusBadge>
                  </li>
                ))}
              </ul>
            </Card>
          </section>

          <Card className="encounter-history-card" title="历史就诊记录">
            {workspace.history.length === 0 ? (
              <div className="empty-state empty-state--compact">
                <span aria-hidden="true" className="empty-check">
                  ·
                </span>
                <strong>暂无既往就诊记录</strong>
                <p>当前患者范围内未返回其他 Encounter。</p>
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
                      <span>Encounter/{item.id}</span>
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
          </Card>
        </>
      )}

      <Card className="manual-note-card" title="当前接诊病历">
        <ManualNoteDraft
          encounter={encounter}
          onWorkflowState={setDraftWorkflowState}
        />
      </Card>
      <Card className="manual-note-card" title="当前接诊诊断草稿">
        <DiagnosisDraft
          encounter={encounter}
          onWorkflowState={setDiagnosisWorkflowState}
        />
      </Card>
    </section>
  );
}

function QuickVisit({
  available,
  onClose,
  onStarted,
}: {
  available: boolean;
  onClose: () => void;
  onStarted: (patient: PatientCandidate, encounter: EncounterSummary) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [patientNumber, setPatientNumber] = useState("");
  const [gender, setGender] = useState<PatientRegistrationInput["gender"]>();
  const [birthDate, setBirthDate] = useState("");
  const [candidates, setCandidates] = useState<PatientCandidate[]>([]);
  const [searched, setSearched] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  const [started, setStarted] = useState<{
    patient: PatientCandidate;
    encounter: EncounterSummary;
  }>();
  const idempotencyKeys = useRef(new Map<string, string>());

  async function findPatients(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() && !phone.trim() && !patientNumber.trim()) {
      setError("请至少输入姓名、手机号或患者号。 ");
      return;
    }

    setWorking(true);
    setError(undefined);
    try {
      const result = await searchPatients({
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(patientNumber.trim()
          ? { patientNumber: patientNumber.trim() }
          : {}),
      });
      setCandidates(result);
      setSearched(true);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function beginEncounter(patient: PatientCandidate) {
    setWorking(true);
    setError(undefined);
    try {
      const encounter = await startEncounter(
        patient.id,
        getStableKey(
          idempotencyKeys.current,
          "encounter",
          `encounter:${patient.id}`,
        ),
      );
      setStarted({ patient, encounter });
      onStarted(patient, encounter);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function createAndBeginEncounter() {
    if (!name.trim()) {
      setError("创建新患者时姓名为必填项。 ");
      return;
    }

    const input: PatientRegistrationInput = {
      name: name.trim(),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(patientNumber.trim() ? { patientNumber: patientNumber.trim() } : {}),
      ...(gender ? { gender } : {}),
      ...(birthDate ? { birthDate } : {}),
    };
    const identity = JSON.stringify(input);
    setWorking(true);
    setError(undefined);
    try {
      const patient = await registerPatient(
        input,
        getStableKey(idempotencyKeys.current, "patient", `patient:${identity}`),
      );
      const encounter = await startEncounter(
        patient.id,
        getStableKey(
          idempotencyKeys.current,
          "encounter",
          `encounter:${patient.id}`,
        ),
      );
      setStarted({ patient, encounter });
      onStarted(patient, encounter);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  return (
    <div
      aria-labelledby="quick-visit-title"
      aria-modal="true"
      className="dialog-backdrop"
      role="dialog"
    >
      <section className="quick-visit-dialog">
        <header className="dialog-header">
          <div>
            <p className="eyebrow">Quick Visit</p>
            <h2 id="quick-visit-title">直接接诊</h2>
          </div>
          <Button aria-label="关闭直接接诊" onClick={onClose} variant="quiet">
            关闭
          </Button>
        </header>

        {!available ? (
          <div className="development-gate" role="status">
            <strong>临床平台尚未就绪</strong>
            <span>
              Patient / Encounter 写入保持关闭，不会保存数据。请先配置并验证
              Medplum。
            </span>
          </div>
        ) : started ? (
          <div className="visit-success" role="status">
            <span aria-hidden="true">✓</span>
            <strong>已进入接诊</strong>
            <p>
              {started.patient.displayName} · Encounter/{started.encounter.id}
            </p>
            <Button onClick={onClose} variant="primary">
              返回工作台
            </Button>
          </div>
        ) : (
          <>
            <p className="dialog-guidance">
              先搜索历史患者；系统只给出候选，必须由医护人员人工确认。
            </p>
            <form className="quick-visit-form" onSubmit={findPatients}>
              <label>
                姓名
                <input
                  autoComplete="off"
                  name="name"
                  onChange={(event) => setName(event.target.value)}
                  type="text"
                  value={name}
                />
              </label>
              <label>
                手机号
                <input
                  autoComplete="off"
                  inputMode="tel"
                  name="phone"
                  onChange={(event) => setPhone(event.target.value)}
                  type="tel"
                  value={phone}
                />
              </label>
              <label>
                患者号
                <input
                  autoComplete="off"
                  name="patientNumber"
                  onChange={(event) => setPatientNumber(event.target.value)}
                  type="text"
                  value={patientNumber}
                />
              </label>
              <div className="form-row">
                <label>
                  性别
                  <select
                    name="gender"
                    onChange={(event) =>
                      setGender(
                        event.target.value
                          ? (event.target
                              .value as PatientRegistrationInput["gender"])
                          : undefined,
                      )
                    }
                    value={gender ?? ""}
                  >
                    <option value="">请选择</option>
                    <option value="female">女</option>
                    <option value="male">男</option>
                    <option value="other">其他</option>
                    <option value="unknown">未知</option>
                  </select>
                </label>
                <label>
                  出生日期
                  <input
                    name="birthDate"
                    onChange={(event) => setBirthDate(event.target.value)}
                    type="date"
                    value={birthDate}
                  />
                </label>
              </div>
              <Button disabled={working} type="submit" variant="primary">
                {working ? "正在处理…" : "搜索历史患者"}
              </Button>
            </form>

            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}

            {searched && (
              <section aria-label="患者搜索结果" className="candidate-results">
                <div className="candidate-results__heading">
                  <strong>
                    {candidates.length > 0
                      ? `发现 ${candidates.length} 位候选患者`
                      : "未找到历史患者"}
                  </strong>
                  <span>请核对脱敏信息，系统不会自动确认身份。</span>
                </div>
                {candidates.map((candidate) => (
                  <article className="patient-candidate" key={candidate.id}>
                    <div>
                      <strong>{candidate.displayName}</strong>
                      <span>
                        {genderLabel(candidate.gender)}
                        {candidate.birthDate ? ` · ${candidate.birthDate}` : ""}
                      </span>
                      {candidate.maskedPhone && (
                        <span>手机号：{candidate.maskedPhone}</span>
                      )}
                      {candidate.patientNumber && (
                        <span>患者号：{candidate.patientNumber}</span>
                      )}
                    </div>
                    <Button
                      disabled={working}
                      onClick={() => void beginEncounter(candidate)}
                    >
                      确认并接诊
                    </Button>
                  </article>
                ))}
                <Button
                  disabled={working}
                  onClick={() => void createAndBeginEncounter()}
                  variant="quiet"
                >
                  {candidates.length > 0
                    ? "以上均不是，创建新患者并接诊"
                    : "创建新患者并接诊"}
                </Button>
              </section>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export function App() {
  const readiness = useClinicalReadiness();
  const [quickVisitOpen, setQuickVisitOpen] = useState(false);
  const [activeVisit, setActiveVisit] = useState<{
    patient: PatientCandidate;
    encounter: EncounterSummary;
  }>();

  return (
    <div className="app-shell">
      <aside className="side-nav">
        <div className="brand-mark" aria-label="AI Clinic OS">
          <span className="brand-symbol">AI</span>
          <span>
            <strong>Clinic OS</strong>
            <small>小诊所工作台</small>
          </span>
        </div>
        <nav aria-label="主导航">
          {navigation.map((item, index) => (
            <button
              className={index === 0 ? "nav-item nav-item--active" : "nav-item"}
              key={item}
              type="button"
            >
              <span aria-hidden="true" className="nav-dot" />
              {item}
            </button>
          ))}
        </nav>
        <p className="foundation-label">Patient Slice v0.2</p>
      </aside>

      <main className="main-content">
        <header className="top-bar">
          <div>
            <p className="eyebrow">Daily Command Center</p>
            <h1>早上好，陈医生</h1>
          </div>
          <div className="top-bar__status" aria-live="polite">
            <FoundationStatus state={readiness} />
            <button className="user-chip" type="button">
              陈医生
            </button>
          </div>
        </header>

        <section className="primary-actions" aria-label="高频操作">
          <Button onClick={() => setQuickVisitOpen(true)} variant="primary">
            ＋ 直接接诊
          </Button>
          <Button disabled>搜索患者</Button>
          <Button disabled>＋ 记支出</Button>
          <span>
            Patient Search / Create / Direct Encounter 已接入安全适配层
          </span>
        </section>

        <section aria-label="今日概览" className="metric-grid">
          {metrics.map((metric) => (
            <article className="metric-card" key={metric.label}>
              <span>{metric.label}</span>
              <strong>{metric.value}</strong>
            </article>
          ))}
        </section>

        {!activeVisit ? (
          <section className="dashboard-grid">
            <Card title="开始接诊">
              <div className="empty-state">
                <span aria-hidden="true" className="empty-icon">
                  ＋
                </span>
                <strong>今天还没有接诊记录</strong>
                <p>从“直接接诊”搜索并人工确认患者，或完成最小建档。</p>
              </div>
            </Card>

            <Card title="需要处理">
              <div className="empty-state empty-state--compact">
                <span aria-hidden="true" className="empty-check">
                  ·
                </span>
                <strong>暂无可安全聚合的待处理事项</strong>
                <p>库存、收费和随访将在各自权威数据源接入后显示。</p>
              </div>
            </Card>
          </section>
        ) : (
          <DoctorWorkspacePanel
            encounter={activeVisit.encounter}
            key={activeVisit.encounter.id}
          />
        )}
      </main>

      {quickVisitOpen && (
        <QuickVisit
          available={readiness === "ready"}
          onClose={() => setQuickVisitOpen(false)}
          onStarted={(patient, encounter) =>
            setActiveVisit({ patient, encounter })
          }
        />
      )}
    </div>
  );
}
