import { useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  FontScaleToggle,
  StatusBadge,
  type FontScale,
} from "@ai-clinic/ui";
import {
  NavBillingIcon,
  NavDrugIcon,
  NavNurseIcon,
  NavPatientIcon,
  NavSettingsIcon,
  NavTodayIcon,
} from "./assets/figma/nav-icons";
import {
  applyAiDraftToNoteDraft,
  ClinicApiError,
  confirmPatient,
  generateAiDraft,
  getPendingAiDraft,
  getBillableServiceItems,
  getClinicProfile,
  getDoctorWorkspace,
  getDrug,
  getInventoryStatus,
  getEncounterNoteDraft,
  getStaffRoster,
  getWorkspaceCapabilityScope,
  registerPatient,
  reviewAiDraft,
  saveEncounterNoteDraft,
  searchPatients,
  startEncounter,
  searchDrugs,
  type AiDraft,
  type AiDraftCandidate,
  type ClinicProfileReadResult,
  type DoctorWorkspace,
  type DrugCatalogItem,
  type InventoryStatusSnapshot,
  type EncounterSummary,
  type PatientCandidate,
  type PatientRegistrationInput,
  type PatientSearchInput,
  type StaffRosterView,
  type WorkspaceCapabilityScopeReadResult,
} from "./api/clinic-api";

type ClinicalReadiness = "checking" | "ready" | "unconfigured" | "unavailable";
type DraftWorkflowState =
  "loading" | "loaded" | "unsaved" | "saved" | "version-conflict" | "error";

interface ReadinessPayload {
  status?: "ok" | "not_ready";
  checks?: { clinicalPlatform?: "ok" | "unconfigured" | "unavailable" };
}

const navigation = [
  { id: "今日接诊", label: "今日接诊", icon: NavTodayIcon },
  { id: "患者", label: "患者", icon: NavPatientIcon },
  { id: "药品", label: "药品", icon: NavDrugIcon },
  { id: "收费发药", label: "收费发药", icon: NavBillingIcon },
  { id: "护士台", label: "护士台", icon: NavNurseIcon },
  { id: "诊所设置", label: "诊所设置", icon: NavSettingsIcon },
] as const;

type NavigationId = (typeof navigation)[number]["id"];

const FONT_SCALE_STORAGE_KEY = "clinic-font-scale";

const homeMetrics = [
  {
    label: "今日患者",
    value: "0 人",
    hint: "尚无已开始接诊",
    tone: "success" as const,
  },
  {
    label: "待确认病历",
    value: "未聚合",
    hint: "需医生签署时显示",
    tone: "warning" as const,
  },
  {
    label: "候诊中",
    value: "未接入",
    hint: "不依赖预约队列",
    tone: "info" as const,
  },
  {
    label: "阻断风险",
    value: "未聚合",
    hint: "安全核对未开始",
    tone: "danger" as const,
  },
] as const;

function readStoredFontScale(): FontScale {
  if (typeof window === "undefined") return "large";
  const stored = window.localStorage.getItem(FONT_SCALE_STORAGE_KEY);
  return stored === "standard" || stored === "large" || stored === "xlarge"
    ? stored
    : "large";
}

function useFontScale(): [FontScale, (value: FontScale) => void] {
  const [scale, setScale] = useState<FontScale>(readStoredFontScale);

  useEffect(() => {
    document.documentElement.dataset.fontScale = scale;
    window.localStorage.setItem(FONT_SCALE_STORAGE_KEY, scale);
  }, [scale]);

  return [scale, setScale];
}

function fontScaleLabel(scale: FontScale): string {
  return (
    {
      standard: "标准",
      large: "大号",
      xlarge: "特大",
    } as const
  )[scale];
}

function formatUtilityClock(value = new Date()): string {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(value);
}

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
    return <StatusBadge tone="success">● 临床平台连接正常</StatusBadge>;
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

function matchEvidenceLabel(matchedBy: PatientCandidate["matchedBy"]): string {
  const hasName = matchedBy.includes("name");
  const hasPhone = matchedBy.includes("phone");
  const hasNumber = matchedBy.includes("patientNumber");
  if (hasName && hasPhone) return "姓名＋手机号一致";
  if (hasNumber) return "患者号精确匹配";
  if (hasName) return "仅姓名相同";
  if (hasPhone) return "手机号匹配";
  return "需人工核对";
}

function parseDirectorySearch(raw: string): PatientSearchInput | undefined {
  const query = raw.trim();
  if (!query) return undefined;
  if (/^\d{5,}$/.test(query)) return { phone: query };
  if (
    /^[A-Za-z][A-Za-z0-9._-]{1,}$/.test(query) ||
    /[A-Za-z].*\d|\d.*[A-Za-z]/.test(query)
  ) {
    return { patientNumber: query };
  }
  return { name: query };
}

function PendingFeaturePanel({
  actionLabel,
  blockedReason,
  emptyBody,
  emptyTitle,
  kpis,
  notes,
  tableHeaders,
}: {
  actionLabel: string;
  blockedReason: string;
  emptyBody: string;
  emptyTitle: string;
  kpis?: Array<{ label: string; hint: string }>;
  notes?: string[];
  tableHeaders?: string[];
}) {
  const blockedId = `${actionLabel.replace(/\s+/g, "-")}-blocked`;
  return (
    <div className="pending-feature">
      {kpis && kpis.length > 0 && (
        <section className="drug-kpi-grid pending-feature__kpis">
          {kpis.map((kpi) => (
            <article className="drug-kpi" key={kpi.label}>
              <span>{kpi.label}</span>
              <div>
                <strong>未聚合</strong>
                <StatusBadge tone="neutral">{kpi.hint}</StatusBadge>
              </div>
            </article>
          ))}
        </section>
      )}
      <section className="patient-panel">
        {tableHeaders && tableHeaders.length > 0 && (
          <div className="pending-feature__table" role="table">
            <div className="patient-results-table__head" role="row">
              {tableHeaders.map((header) => (
                <span key={header} role="columnheader">
                  {header}
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="empty-state empty-state--compact">
          <strong>{emptyTitle}</strong>
          <p>{emptyBody}</p>
        </div>
        {notes?.map((note) => (
          <p className="patient-privacy-note" key={note}>
            {note}
          </p>
        ))}
        <Button
          aria-describedby={blockedId}
          disabled
          type="button"
          variant="primary"
        >
          {actionLabel}
        </Button>
        <p id={blockedId}>{blockedReason}</p>
      </section>
    </div>
  );
}

function NurseDeskPage() {
  return (
    <section aria-labelledby="nurse-desk-title" className="nurse-desk-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">护理工作台</p>
          <h2 id="nurse-desk-title">护理工作台</h2>
          <p>优先完成到诊确认、生命体征与患者核对；医生专属操作保持锁定。</p>
        </div>
        <StatusBadge tone="warning">待处理未聚合</StatusBadge>
      </header>

      <div className="nurse-cta-row">
        <section className="nurse-cta nurse-cta--primary">
          <div>
            <strong>患者到诊</strong>
            <p>人工确认患者身份与本次到诊。到诊不是开始诊疗。</p>
          </div>
          <Button disabled type="button" variant="secondary">
            到诊确认 →
          </Button>
        </section>
        <section className="nurse-cta">
          <div>
            <strong>录入生命体征</strong>
            <p>血压、体温、脉搏、呼吸、血氧。体征服务未接入。</p>
          </div>
          <Button disabled type="button" variant="quiet">
            开始录入 →
          </Button>
        </section>
      </div>

      <section className="drug-kpi-grid">
        {[
          { label: "待确认到诊", hint: "需人工确认" },
          { label: "待测量体征", hint: "按候诊顺序" },
          { label: "待医生处置", hint: "不可由护士完成" },
          { label: "今日随访", hint: "任务未接入" },
        ].map((kpi) => (
          <article className="drug-kpi" key={kpi.label}>
            <span>{kpi.label}</span>
            <div>
              <strong>未聚合</strong>
              <StatusBadge tone="neutral">{kpi.hint}</StatusBadge>
            </div>
          </article>
        ))}
      </section>

      <div className="patient-directory-grid">
        <section className="patient-panel">
          <header className="patient-panel__header">
            <h3>到诊与生命体征队列</h3>
            <StatusBadge tone="info">按到诊时间</StatusBadge>
          </header>
          <div className="empty-state empty-state--compact">
            <strong>暂无可核验的到诊队列</strong>
            <p>
              本页不展示演示患者或体征。预约与到诊不是创建 Encounter 的前提。
            </p>
          </div>
          <div className="patient-consent-note">
            <p>🔒 护士工作台不提供病历签署、诊断确认或处方确认入口。</p>
            <p>需要医生处理的项目仅进入待办，不会自动执行临床动作。</p>
          </div>
        </section>
        <aside className="patient-directory-rail">
          <section className="patient-panel">
            <h3>当前患者</h3>
            <div className="empty-state empty-state--compact">
              <strong>尚未选择患者</strong>
              <p>身份须人工确认后才能录入体征。</p>
            </div>
          </section>
          <section className="patient-panel">
            <h3>生命体征录入</h3>
            <label>
              血压
              <input disabled placeholder="未测量" />
            </label>
            <label>
              体温
              <input disabled placeholder="未测量" />
            </label>
            <label>
              脉搏
              <input disabled placeholder="未测量" />
            </label>
            <label>
              血氧
              <input disabled placeholder="未测量" />
            </label>
            <Button disabled type="button" variant="primary">
              保存生命体征
            </Button>
          </section>
          <section className="patient-block-note patient-block-note--danger">
            <strong>待发药提醒</strong>
            <p>
              核对患者、处方状态、批次与效期；异常时停止发药。当前没有可发药队列。
            </p>
          </section>
        </aside>
      </div>
    </section>
  );
}

function PatientDirectoryPage({
  available,
  onOpenQuickVisit,
}: {
  available: boolean;
  onOpenQuickVisit: () => void;
}) {
  const [mode, setMode] = useState<"search" | "create">("search");
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [gender, setGender] = useState<PatientRegistrationInput["gender"]>();
  const [birthDate, setBirthDate] = useState("");
  const [candidates, setCandidates] = useState<PatientCandidate[]>([]);
  const [searched, setSearched] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [confirmedId, setConfirmedId] = useState<string>();
  const [createdPatient, setCreatedPatient] = useState<PatientCandidate>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  const idempotencyKeys = useRef(new Map<string, string>());

  const selected = candidates.find((candidate) => candidate.id === selectedId);

  async function findPatients(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = parseDirectorySearch(query);
    if (!input) {
      setError("请至少输入姓名、手机号或患者号。");
      return;
    }

    setWorking(true);
    setError(undefined);
    try {
      const result = await searchPatients(input);
      setCandidates(result);
      setSearched(true);
      setSelectedId(undefined);
      setConfirmedId(undefined);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function confirmSelected() {
    if (!selected) return;
    setWorking(true);
    setError(undefined);
    try {
      await confirmPatient(
        selected.id,
        getStableKey(
          idempotencyKeys.current,
          "patient-confirmation",
          `directory-confirmation:${selected.id}`,
        ),
      );
      setConfirmedId(selected.id);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function createPatient(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError("创建新患者时姓名为必填项。");
      return;
    }

    const input: PatientRegistrationInput = {
      name: name.trim(),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(gender ? { gender } : {}),
      ...(birthDate ? { birthDate } : {}),
    };
    setWorking(true);
    setError(undefined);
    try {
      const patient = await registerPatient(
        input,
        getStableKey(
          idempotencyKeys.current,
          "patient",
          `directory-patient:${JSON.stringify(input)}`,
        ),
      );
      setCreatedPatient(patient);
      setCandidates([patient]);
      setSelectedId(patient.id);
      setSearched(true);
      setMode("search");
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  if (mode === "create") {
    return (
      <section
        aria-labelledby="patient-create-title"
        className="patient-directory-page"
      >
        <header className="page-heading">
          <div>
            <p className="eyebrow">新建患者</p>
            <h2 id="patient-create-title">新建患者</h2>
            <p>
              仅填写接诊所需的最小信息；系统先检查相似候选，不自动合并患者。
            </p>
          </div>
          <StatusBadge tone="info">最小建档</StatusBadge>
        </header>

        <form className="patient-create-layout" onSubmit={createPatient}>
          <section className="patient-panel">
            <h3>患者基本信息</h3>
            <label>
              建档姓名 *
              <input
                autoComplete="off"
                name="createName"
                onChange={(event) => setName(event.target.value)}
                type="text"
                value={name}
              />
            </label>
            <label>
              性别 *
              <select
                name="createGender"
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
              出生日期 *
              <input
                name="createBirthDate"
                onChange={(event) => setBirthDate(event.target.value)}
                type="date"
                value={birthDate}
              />
            </label>
            <label>
              联系电话
              <input
                autoComplete="off"
                inputMode="tel"
                name="createPhone"
                onChange={(event) => setPhone(event.target.value)}
                type="tel"
                value={phone}
              />
            </label>
            <label>
              证件类型
              <input disabled type="text" value="未接入本页" />
            </label>
            <label>
              证件号码
              <input disabled type="text" value="仅用于受控核对 · 已脱敏" />
            </label>
            <div className="patient-consent-note">
              <p>
                患者联系与隐私告知状态将在建档后单独记录，不以勾选框代替适用的告知流程。
              </p>
              <p>本页不创建患者登录账号。</p>
            </div>
          </section>

          <aside className="patient-create-rail">
            <section className="patient-panel">
              <header className="patient-panel__header">
                <h3>可能重复的候选</h3>
                <StatusBadge tone="warning">需要人工判断</StatusBadge>
              </header>
              <div className="patient-empty-block">
                <strong>未选择任何现有候选</strong>
                <p>
                  建档前请先在患者页搜索。即使姓名相似，也必须人工选择现有患者或继续新建。
                </p>
              </div>
              <div className="patient-block-note patient-block-note--danger">
                <strong>禁止自动合并</strong>
                <p>即使相似度较高，也必须由工作人员选择现有患者或继续新建。</p>
              </div>
              <StatusBadge tone="info">继续新建</StatusBadge>
            </section>
            <section className="patient-panel">
              <h3>临床信息初始状态</h3>
              <ul className="patient-clinical-unknowns">
                <li>
                  <span>过敏史</span>
                  <StatusBadge tone="warning">NOT_ESTABLISHED</StatusBadge>
                </li>
                <li>
                  <span>既往史</span>
                  <StatusBadge tone="neutral">待问诊补充</StatusBadge>
                </li>
              </ul>
              <p className="patient-unknown-warning">
                空字段不会被解释为“无过敏”。
              </p>
            </section>
          </aside>

          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <footer className="patient-create-actions">
            <p>创建后生成患者号并记录审计；不会自动创建 Encounter。</p>
            <div>
              <Button
                onClick={() => {
                  setMode("search");
                  setError(undefined);
                }}
                type="button"
                variant="secondary"
              >
                取消
              </Button>
              <Button
                disabled={!available || working || !name.trim()}
                type="submit"
                variant="primary"
              >
                {working ? "正在创建…" : "创建患者"}
              </Button>
            </div>
          </footer>
        </form>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="patient-directory-title"
      className="patient-directory-page"
    >
      <header className="page-heading">
        <div>
          <p className="eyebrow">患者管理</p>
          <h2 id="patient-directory-title">患者</h2>
          <p>先搜索、再核对候选证据；同名或信息冲突时必须人工选择。</p>
        </div>
        <Button
          onClick={() => {
            setMode("create");
            setError(undefined);
          }}
          variant="primary"
        >
          ＋ 新建患者
        </Button>
      </header>

      <form className="patient-search" onSubmit={findPatients}>
        <label>
          姓名 / 手机号 / 患者号
          <input
            autoComplete="off"
            name="directoryQuery"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="⌕  姓名 / 手机号 / 患者号"
            type="search"
            value={query}
          />
        </label>
        <Button
          disabled={!available || working}
          type="submit"
          variant="primary"
        >
          {working ? "正在搜索…" : "搜索患者"}
        </Button>
        <Button disabled type="button" variant="secondary">
          扫描患者码
        </Button>
      </form>

      <aside className="patient-match-warning">
        <span aria-hidden="true">！</span>
        <p>
          系统仅返回候选和匹配证据，不会根据姓名、手机号或身份证片段自动合并患者。
        </p>
      </aside>

      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {createdPatient && (
        <p className="patient-created-note" role="status">
          已创建患者 {createdPatient.displayName}
          {createdPatient.patientNumber
            ? ` · ${createdPatient.patientNumber}`
            : ""}
          。未自动创建 Encounter，仍需人工确认身份。
        </p>
      )}

      <div className="patient-directory-grid">
        <section
          aria-label="患者搜索结果"
          className="patient-panel patient-results"
        >
          <header className="patient-panel__header">
            <h3>搜索结果</h3>
            <StatusBadge tone="info">
              {searched ? `${candidates.length} 位候选` : "尚未搜索"}
            </StatusBadge>
          </header>

          <div
            className="patient-results-table"
            role="table"
            aria-label="搜索结果"
          >
            <div className="patient-results-table__head" role="row">
              <span role="columnheader">患者</span>
              <span role="columnheader">联系信息</span>
              <span role="columnheader">匹配证据</span>
              <span role="columnheader">状态</span>
              <span role="columnheader">操作</span>
            </div>
            {!searched ? (
              <div className="empty-state empty-state--compact">
                <strong>从搜索开始，不要自动合并</strong>
                <p>同名、缺号或冲突时只能人工选择已有患者或创建新患者。</p>
              </div>
            ) : candidates.length === 0 ? (
              <div className="empty-state empty-state--compact">
                <strong>未找到历史患者</strong>
                <p>没有可信候选时，可创建新患者，不覆盖或合并现有记录。</p>
              </div>
            ) : (
              candidates.map((candidate) => (
                <div
                  className="patient-results-table__row"
                  role="row"
                  key={candidate.id}
                >
                  <span role="cell">
                    <strong>{candidate.displayName}</strong>
                    <small>
                      {genderLabel(candidate.gender)}
                      {candidate.birthDate ? ` · ${candidate.birthDate}` : ""}
                    </small>
                  </span>
                  <span role="cell">{candidate.maskedPhone ?? "未记录"}</span>
                  <span role="cell">
                    {matchEvidenceLabel(candidate.matchedBy)}
                  </span>
                  <span role="cell">
                    <StatusBadge
                      tone={
                        confirmedId === candidate.id ? "success" : "warning"
                      }
                    >
                      {confirmedId === candidate.id ? "已确认" : "需人工确认"}
                    </StatusBadge>
                  </span>
                  <span role="cell">
                    <Button
                      onClick={() => setSelectedId(candidate.id)}
                      type="button"
                      variant="quiet"
                    >
                      {confirmedId === candidate.id ? "查看 →" : "核对 →"}
                    </Button>
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="patient-create-hint">
            <div>
              <strong>没有可信候选？</strong>
              <p>创建新患者，不覆盖或合并现有记录。创建后仍需核对身份信息。</p>
            </div>
            <Button
              onClick={() => {
                setMode("create");
                setError(undefined);
              }}
              type="button"
              variant="secondary"
            >
              创建新患者
            </Button>
          </div>

          <div className="patient-privacy-note">
            <strong>隐私与审计</strong>
            <p>
              患者搜索、敏感读取、身份更正与合并操作均记录审计；普通日志不保存完整患者对象。
            </p>
          </div>
        </section>

        <div className="patient-directory-rail">
          <section className="patient-panel">
            <h3>候选患者核对</h3>
            {selected ? (
              <dl className="patient-review-list">
                <div>
                  <dt>患者</dt>
                  <dd>
                    {selected.displayName} · {genderLabel(selected.gender)}
                    {selected.birthDate ? ` · ${selected.birthDate}` : ""}
                  </dd>
                </div>
                <div>
                  <dt>患者号</dt>
                  <dd>{selected.patientNumber ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>手机号</dt>
                  <dd>{selected.maskedPhone ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>出生日期</dt>
                  <dd>{selected.birthDate ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>最近就诊</dt>
                  <dd>本页未接入就诊摘要</dd>
                </div>
                <div>
                  <dt>既往史</dt>
                  <dd>待问诊补充</dd>
                </div>
              </dl>
            ) : (
              <div className="empty-state empty-state--compact">
                <strong>尚未选择候选</strong>
                <p>搜索后点选核对，系统不会根据姓名或手机号自动确认身份。</p>
              </div>
            )}
            {selected && (
              <div className="patient-review-tags">
                <StatusBadge tone="info">
                  {matchEvidenceLabel(selected.matchedBy)}
                </StatusBadge>
                <StatusBadge
                  tone={confirmedId === selected.id ? "success" : "warning"}
                >
                  {confirmedId === selected.id ? "已人工确认" : "仍需人工确认"}
                </StatusBadge>
              </div>
            )}
          </section>

          <section className="patient-confirm">
            <h3>确认使用此患者？</h3>
            <p>确认后用于本次就诊；该操作不会合并其他候选患者。</p>
            <div className="patient-confirm__actions">
              <Button
                disabled={!available || working || !selected}
                onClick={() => void confirmSelected()}
                type="button"
                variant="primary"
              >
                人工确认患者
              </Button>
              <Button
                disabled={!selected}
                onClick={() => setSelectedId(undefined)}
                type="button"
                variant="secondary"
              >
                取消
              </Button>
            </div>
          </section>

          <section className="patient-qv-hint">
            <strong>身份确认后</strong>
            <p>可直接创建 Quick Visit，不要求先有预约。</p>
            <Button
              disabled={confirmedId === undefined}
              onClick={onOpenQuickVisit}
              type="button"
              variant="secondary"
            >
              打开直接接诊
            </Button>
          </section>
        </div>
      </div>

      {selected && confirmedId === selected.id && (
        <section
          aria-labelledby="patient-chart-title"
          className="patient-chart"
        >
          <header className="page-heading">
            <div>
              <p className="eyebrow">患者档案</p>
              <h3 id="patient-chart-title">患者档案</h3>
              <p>
                只展示已人工确认患者的只读摘要。过敏史未建立时保持未知，不解释为“无过敏”。
              </p>
            </div>
            <StatusBadge tone="success">已人工确认</StatusBadge>
          </header>
          <div className="patient-directory-grid">
            <section className="patient-panel">
              <h3>基本信息</h3>
              <dl className="patient-review-list">
                <div>
                  <dt>患者</dt>
                  <dd>
                    {selected.displayName} · {genderLabel(selected.gender)}
                    {selected.birthDate ? ` · ${selected.birthDate}` : ""}
                  </dd>
                </div>
                <div>
                  <dt>患者号</dt>
                  <dd>{selected.patientNumber ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>手机号</dt>
                  <dd>{selected.maskedPhone ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>过敏史</dt>
                  <dd>NOT_ESTABLISHED</dd>
                </div>
                <div>
                  <dt>既往就诊</dt>
                  <dd>本页未接入就诊摘要</dd>
                </div>
              </dl>
              <div className="empty-state empty-state--compact">
                <strong>暂无已确认过敏记录</strong>
                <p>空字段不会被补成阴性过敏史，也不出示演示过敏原。</p>
              </div>
              <Button disabled type="button" variant="secondary">
                复核并记录过敏史
              </Button>
            </section>
            <aside className="patient-directory-rail">
              <section className="patient-panel">
                <h3>下一步</h3>
                <p>确认身份后可直接创建 Encounter，不要求先有预约。</p>
                <Button
                  onClick={onOpenQuickVisit}
                  type="button"
                  variant="primary"
                >
                  为此患者开始接诊
                </Button>
              </section>
              <section className="patient-block-note">
                <strong>合并与更正</strong>
                <p>身份更正与合并须走受控审计流程。本页不自动合并同名患者。</p>
              </section>
            </aside>
          </div>
        </section>
      )}
    </section>
  );
}

function drugStatusLabel(status: DrugCatalogItem["status"]): string {
  return (
    {
      ACTIVE: "在用",
      INACTIVE: "已停用",
      ARCHIVED: "已归档",
    } as const
  )[status];
}

function drugStatusTone(
  status: DrugCatalogItem["status"],
): "success" | "warning" | "neutral" {
  return (
    {
      ACTIVE: "success",
      INACTIVE: "warning",
      ARCHIVED: "neutral",
    } as const
  )[status];
}

function inventoryStatusLabel(
  status: InventoryStatusSnapshot["status"],
): string {
  return (
    {
      IN_STOCK: "有库存（仅状态参考）",
      OUT_OF_STOCK: "缺货（仅状态参考）",
      NOT_TRACKED: "未跟踪库存",
      UNAVAILABLE: "库存状态暂不可用",
    } as const
  )[status];
}

function inventoryStatusTone(
  status: InventoryStatusSnapshot["status"],
): "success" | "warning" | "danger" | "neutral" {
  return (
    {
      IN_STOCK: "success",
      OUT_OF_STOCK: "warning",
      NOT_TRACKED: "neutral",
      UNAVAILABLE: "danger",
    } as const
  )[status];
}

function BillingShellPage() {
  const [state, setState] = useState<
    "loading" | "unconfigured" | "configured" | "error"
  >("loading");
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    getBillableServiceItems()
      .then(() => {
        if (!active) return;
        setState("configured");
      })
      .catch((requestError) => {
        if (!active) return;
        setError(errorMessage(requestError));
        setState(
          requestError instanceof ClinicApiError &&
            requestError.code === "BILLING_PROVIDER_UNCONFIGURED"
            ? "unconfigured"
            : "error",
        );
      });

    return () => {
      active = false;
    };
  }, []);

  const chargeStepDetail =
    state === "loading"
      ? "正在检查来源…"
      : state === "configured"
        ? "目录契约已就绪"
        : state === "unconfigured"
          ? "来源尚未配置"
          : "来源暂不可用";
  const chargeStepTone =
    state === "configured"
      ? ("info" as const)
      : state === "loading"
        ? ("neutral" as const)
        : ("warning" as const);

  const billingSteps = [
    {
      label: "确认处方",
      detail: "未接入本页",
      tone: "neutral" as const,
    },
    {
      label: "收费",
      detail: chargeStepDetail,
      tone: chargeStepTone,
    },
    {
      label: "核对批次",
      detail: "待处理",
      tone: "neutral" as const,
    },
    {
      label: "发药确认",
      detail: "已阻断",
      tone: "danger" as const,
    },
  ];

  return (
    <section aria-label="经营收费" className="billing-shell-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">收费与发药</p>
          <h2>经营收费</h2>
          <p>先完成收费，再依据已确认处方核对患者、批次与数量后发药。</p>
        </div>
        <StatusBadge tone="neutral">Billing Contract Shell</StatusBadge>
      </header>

      <ol className="billing-stepper" aria-label="收费发药流程">
        {billingSteps.map((step, index) => (
          <li
            className={`billing-stepper__item billing-stepper__item--${step.tone}`}
            key={step.label}
          >
            <span aria-hidden="true" className="billing-stepper__index">
              {index + 1}
            </span>
            <div>
              <strong>{step.label}</strong>
              <span>{step.detail}</span>
            </div>
          </li>
        ))}
      </ol>

      <div className="billing-stage">
        <div className="billing-stage__main">
          <section className="billing-card">
            <h3>当前就诊与处方</h3>
            <p className="billing-card__lede">
              暂无绑定到本页的就诊、处方或收费单。
            </p>
            <p>收费单与处方项目绑定，不能由前端替换其他处方或患者。</p>
          </section>

          <section className="billing-card">
            <header className="billing-card__header">
              <h3>收费项目</h3>
              <StatusBadge tone="neutral">未出示金额</StatusBadge>
            </header>
            <div className="billing-table" role="table" aria-label="收费项目">
              <div className="billing-table__head" role="row">
                <span role="columnheader">项目</span>
                <span role="columnheader">数量</span>
                <span role="columnheader">单价</span>
                <span role="columnheader">小计</span>
                <span role="columnheader">发药状态</span>
              </div>
              <div className="empty-state empty-state--compact">
                {state === "loading" && <strong>正在检查经营收费来源…</strong>}
                {state === "unconfigured" && (
                  <>
                    <strong>经营收费来源尚未配置</strong>
                    <p>
                      当前不显示服务项目、收费记录或日报数据。临床接诊、病历和处方流程不受影响。
                    </p>
                  </>
                )}
                {state === "configured" && (
                  <>
                    <strong>经营收费来源已就绪</strong>
                    <p>
                      服务项目读取契约已就绪；收费记录、日报与支付能力仅在获批准的经营来源接入后显示。
                    </p>
                  </>
                )}
                {state === "error" && (
                  <>
                    <strong>经营收费来源暂不可用</strong>
                    <p>{error}</p>
                    <p>
                      不会显示估算收费或经营金额；请继续使用独立的临床流程。
                    </p>
                  </>
                )}
              </div>
            </div>
          </section>

          <section className="billing-card billing-card--actions">
            <strong>收费与发药过账未在此页开放</strong>
            <p>
              下一步仍须在获批准的经营来源中完成收费，再核对发药批次与实际数量。
            </p>
          </section>
        </div>

        <aside className="billing-stage__rail" aria-label="发药核对">
          <section className="billing-card">
            <h3>发药批次核对</h3>
            <p className="billing-card__lede">FEFO 推荐</p>
            <div className="empty-state empty-state--compact">
              <strong>批次推荐未接入</strong>
              <p>
                批次和实际数量仍需工作人员核对。不会在此页出示演示批次或库存数量。
              </p>
            </div>
            <StatusBadge tone="warning">尚未完成核对</StatusBadge>
          </section>

          <section className="billing-card">
            <h3>发药安全检查</h3>
            <ul className="billing-check-list">
              <li>
                <span>患者与处方绑定</span>
                <StatusBadge tone="neutral">待绑定</StatusBadge>
              </li>
              <li>
                <span>收费状态</span>
                <StatusBadge tone={chargeStepTone}>
                  {chargeStepDetail}
                </StatusBadge>
              </li>
              <li>
                <span>批次与数量</span>
                <StatusBadge tone="warning">待核对</StatusBadge>
              </li>
              <li>
                <span>发药确认</span>
                <StatusBadge tone="danger">已阻断</StatusBadge>
              </li>
            </ul>
          </section>

          <section className="billing-blocked" role="status">
            <strong>无法确认发药</strong>
            <p>
              请先完成收费来源接入，并在独立发药流程中核对批次与实际发药数量。
            </p>
            <StatusBadge tone="danger">操作已阻断</StatusBadge>
          </section>
        </aside>
      </div>

      <section
        aria-labelledby="dispense-result-title"
        className="dispense-result"
      >
        <header className="dispense-result__header">
          <div>
            <h3 id="dispense-result-title">发药结果</h3>
            <p>
              发药完成后，打印失败作为可重试任务，不回滚库存事务或
              MedicationDispense。当前尚未完成发药，本区不展示演示结果。
            </p>
          </div>
          <StatusBadge tone="neutral">尚未发药</StatusBadge>
        </header>

        <section className="dispense-summary" role="status">
          <div>
            <strong>尚未完成发药确认</strong>
            <p>暂无绑定到本页的就诊、处方、发药人或发药结果编号。</p>
            <p>无已完成的库存扣减或临床发药记录可同步。</p>
          </div>
          <div className="dispense-summary__badges">
            <StatusBadge tone="neutral">库存未扣减</StatusBadge>
            <StatusBadge tone="neutral">临床记录未同步</StatusBadge>
          </div>
        </section>

        <div className="dispense-result__stage">
          <section className="billing-card">
            <h3>已发药项目</h3>
            <div
              className="billing-table dispense-items-table"
              role="table"
              aria-label="已发药项目"
            >
              <div className="dispense-items-table__head" role="row">
                <span role="columnheader">药品</span>
                <span role="columnheader">批号 / 效期</span>
                <span role="columnheader">实际数量</span>
                <span role="columnheader">状态</span>
              </div>
              <div className="empty-state empty-state--compact">
                <strong>暂无已发药项目</strong>
                <p>
                  不会在此页出示演示药品、批号、效期或实际数量。发药确认仍被阻断。
                </p>
              </div>
            </div>
            <p className="drug-integrity-note">
              <strong>事务与审计</strong>
              同一 idempotency_key 用于协调 ERP 库存扣减与 FHIR
              MedicationDispense。如发生超时，应先查询结果，不重复扣减库存。本页没有已完成发药事务，因此不展示
              correlation_id。
            </p>
          </section>

          <aside className="dispense-result__rail" aria-label="打印与归档">
            <section className="billing-card">
              <h3>打印任务</h3>
              <ul className="billing-check-list">
                <li>
                  <span>用药标签</span>
                  <StatusBadge tone="neutral">未开放</StatusBadge>
                </li>
                <li>
                  <span>用药清单</span>
                  <StatusBadge tone="neutral">未开放</StatusBadge>
                </li>
                <li>
                  <span>收费收据</span>
                  <StatusBadge tone="neutral">未开放</StatusBadge>
                </li>
              </ul>
              <Button
                aria-describedby="retry-print-blocked"
                disabled
                type="button"
                variant="primary"
              >
                重打用药标签
              </Button>
              <p id="retry-print-blocked">
                无法重打。打印是可降级能力，且当前没有已完成的发药记录可打印。
              </p>
            </section>

            <section className="dispense-print-policy">
              <strong>！ 打印失败不会回滚发药</strong>
              <p>
                患者药品、库存和发药记录一旦生效，不得因打印失败而撤销。请使用手写标签连续性流程，并在获批准的打印路径稍后重打。
              </p>
              <StatusBadge tone="neutral">无待重试打印任务</StatusBadge>
            </section>
          </aside>
        </div>

        <section className="billing-card dispense-visit-complete">
          <div>
            <h3>完成本次就诊</h3>
            <p>
              确认已向患者说明用药并处理打印替代流程后，可归档本次就诊。当前没有已完成发药或可归档就诊。
            </p>
            <StatusBadge tone="neutral">随访任务未接入</StatusBadge>
          </div>
          <div className="dispense-visit-complete__actions">
            <Button
              aria-describedby="visit-complete-blocked"
              disabled
              type="button"
              variant="primary"
            >
              完成并归档就诊
            </Button>
            <p id="visit-complete-blocked">无法归档就诊。发药确认仍被阻断。</p>
          </div>
        </section>
      </section>

      <section
        aria-labelledby="receipt-review-title"
        className="billing-card pending-feature"
      >
        <header className="billing-card__header">
          <h3 id="receipt-review-title">收款与冲正</h3>
          <StatusBadge tone="neutral">经营来源未接入</StatusBadge>
        </header>
        <p className="billing-card__lede">
          只复核已过账经营记录。本页不展示演示金额，也不开放收款过账或冲正过账。
        </p>
        <div className="empty-state empty-state--compact">
          <strong>暂无已过账收款记录</strong>
          <p>
            不出示待核金额或到账方式样例。线下或已核实的外部到账须在获批准经营来源中处理。
          </p>
        </div>
        <div className="pending-feature__actions">
          <Button
            aria-describedby="receipt-review-blocked"
            disabled
            type="button"
            variant="secondary"
          >
            复核收款记录
          </Button>
          <Button
            aria-describedby="receipt-review-blocked"
            disabled
            type="button"
            variant="secondary"
          >
            复核冲正申请
          </Button>
        </div>
        <p id="receipt-review-blocked">
          无法复核。没有已过账收款或冲正申请可绑定到本页。
        </p>
      </section>

      <section
        aria-labelledby="dispense-verify-title"
        className="billing-card pending-feature"
      >
        <header className="billing-card__header">
          <h3 id="dispense-verify-title">发药核验与退药</h3>
          <StatusBadge tone="warning">发药确认仍被阻断</StatusBadge>
        </header>
        <p className="billing-card__lede">
          核验患者、处方状态、批次与实际数量。过期或隔离库存不得正常发出。
        </p>
        <div className="billing-table" role="table" aria-label="发药核验">
          <div className="billing-table__head" role="row">
            <span role="columnheader">处方</span>
            <span role="columnheader">药品</span>
            <span role="columnheader">批次 / 效期</span>
            <span role="columnheader">核验结果</span>
          </div>
          <div className="empty-state empty-state--compact">
            <strong>暂无可核验发药</strong>
            <p>不出示演示处方、药品或批次。负库存发药不是默认策略。</p>
          </div>
        </div>
        <div className="pending-feature__actions">
          <Button
            aria-describedby="dispense-verify-blocked"
            disabled
            type="button"
            variant="secondary"
          >
            复核本次发药
          </Button>
          <Button
            aria-describedby="dispense-verify-blocked"
            disabled
            type="button"
            variant="secondary"
          >
            提交退药复核
          </Button>
        </div>
        <p id="dispense-verify-blocked">
          无法核验或退药。没有已确认发药记录，退药须走可审计库存事务。
        </p>
      </section>

      <section
        aria-labelledby="expense-audit-title"
        className="billing-card pending-feature"
      >
        <header className="billing-card__header">
          <h3 id="expense-audit-title">支出与审计查询</h3>
          <StatusBadge tone="neutral">授权范围内只读</StatusBadge>
        </header>
        <p className="billing-card__lede">
          查询授权范围内的经营支出与审计事件。导出本身也要被审计，本页不提供下载全部。
        </p>
        <div className="empty-state empty-state--compact">
          <strong>暂无已过账支出或可展示审计事件</strong>
          <p>不估算经营支出，也不在普通界面展示未脱敏患者对象。</p>
        </div>
        <Button
          aria-describedby="expense-audit-blocked"
          disabled
          type="button"
          variant="secondary"
        >
          查询授权范围内的记录
        </Button>
        <p id="expense-audit-blocked">无法查询。支出与审计检索来源未接入。</p>
      </section>

      <p className="billing-shell-page__notice">
        收费是经营记录，不是临床记录、处方、支付、发药确认或财务报表。此页面不提供收费、作废、支付、退款、发票、税务或库存操作。
      </p>
    </section>
  );
}

function DrugCatalogPage() {
  const [query, setQuery] = useState("");
  const [drugs, setDrugs] = useState<DrugCatalogItem[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string>();
  const [selectedDrug, setSelectedDrug] = useState<DrugCatalogItem>();
  const [detailState, setDetailState] = useState<"idle" | "loading" | "error">(
    "idle",
  );
  const [detailError, setDetailError] = useState<string>();
  const [inventoryStatus, setInventoryStatus] =
    useState<InventoryStatusSnapshot>();
  const [inventoryState, setInventoryState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [inventoryError, setInventoryError] = useState<string>();
  const [inventoryTab, setInventoryTab] = useState<
    "药品资料" | "库位管理" | "采购入库" | "库存事务" | "价格与服务"
  >("药品资料");

  async function loadDrugs(search?: string) {
    setState("loading");
    setError(undefined);
    try {
      const result = await searchDrugs(search);
      setDrugs(result);
      setState("ready");
    } catch (requestError) {
      setDrugs([]);
      setState("error");
      setError(errorMessage(requestError));
    }
  }

  useEffect(() => {
    void loadDrugs();
  }, []);

  async function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSelectedDrug(undefined);
    setDetailError(undefined);
    setDetailState("idle");
    setInventoryStatus(undefined);
    setInventoryError(undefined);
    setInventoryState("idle");
    await loadDrugs(query.trim() || undefined);
  }

  async function selectDrug(drugId: string) {
    setDetailState("loading");
    setDetailError(undefined);
    setSelectedDrug(undefined);
    setInventoryStatus(undefined);
    setInventoryError(undefined);
    setInventoryState("idle");
    try {
      const result = await getDrug(drugId);
      setSelectedDrug(result);
      setDetailState("idle");
      setInventoryState("loading");
      try {
        const status = await getInventoryStatus(drugId);
        setInventoryStatus(status);
        setInventoryState("ready");
      } catch (requestError) {
        setInventoryState("error");
        setInventoryError(errorMessage(requestError));
      }
    } catch (requestError) {
      setDetailState("error");
      setDetailError(errorMessage(requestError));
    }
  }

  function clearSelectedDrug() {
    setSelectedDrug(undefined);
    setDetailState("idle");
    setDetailError(undefined);
    setInventoryStatus(undefined);
    setInventoryError(undefined);
    setInventoryState("idle");
  }

  const catalogCountLabel = state === "ready" ? `${drugs.length} 项` : "未聚合";
  const showDrugProfile = detailState === "idle" && Boolean(selectedDrug);

  return (
    <section aria-labelledby="drug-catalog-title" className="drug-catalog-page">
      <header className="drug-catalog-page__header">
        <div>
          <p className="eyebrow">药品与库存</p>
          <h2 id="drug-catalog-title">药品目录</h2>
          <p>
            查询诊所药品目录并核对规格、剂型、状态、来源与更新时间。药品信息不构成处方、发药或临床建议。库存数量只能通过可审计事务变更，本页不直接改余额。
          </p>
        </div>
        <StatusBadge tone="neutral">仅查看</StatusBadge>
      </header>

      <nav aria-label="药品库存分区" className="drug-subnav">
        {(
          [
            "药品资料",
            "库位管理",
            "采购入库",
            "库存事务",
            "价格与服务",
          ] as const
        ).map((tab) => (
          <button
            className={
              inventoryTab === tab
                ? "drug-subnav__item drug-subnav__item--active"
                : "drug-subnav__item"
            }
            key={tab}
            onClick={() => setInventoryTab(tab)}
            type="button"
          >
            {tab}
          </button>
        ))}
      </nav>

      {inventoryTab !== "药品资料" && (
        <PendingFeaturePanel
          actionLabel={
            inventoryTab === "库位管理"
              ? "复核库位"
              : inventoryTab === "采购入库"
                ? "提交入库复核"
                : inventoryTab === "库存事务"
                  ? "查看库存事务"
                  : "复核价格与服务"
          }
          blockedReason={
            inventoryTab === "库位管理"
              ? "无法复核库位。库位、批次与货位来源未接入，本页不直接改库存余额。"
              : inventoryTab === "采购入库"
                ? "无法提交入库。采购与入库须走可审计 ERP 事务，本页不开放过账。"
                : inventoryTab === "库存事务"
                  ? "无法查看库存事务。盘点、隔离、过期处理与冲正须在库存权威系统完成。"
                  : "无法复核价格与服务。价目与服务项目须来自经营权威来源，本页不估算金额。"
          }
          emptyBody={
            inventoryTab === "库位管理"
              ? "不出示演示库位、批次或数量。过期或隔离库存不能按常规发出。"
              : inventoryTab === "采购入库"
                ? "不出示演示采购单或入库数量。单位换算须走集中转换，不在此页临时换算。"
                : inventoryTab === "库存事务"
                  ? "不出示演示库存流水。药品与库存记录不可硬删除。"
                  : "不出示演示价目或服务项目金额。库存可见性不得影响临床推荐。"
          }
          emptyTitle={`暂无${inventoryTab}数据`}
          kpis={[
            { hint: "未接入", label: "待处理" },
            { hint: "批次未接入", label: "近效期" },
            { hint: "禁止发药须走库存事务", label: "隔离/过期" },
          ]}
          notes={[
            "库存数量只能通过可审计事务变更。本页不直接改余额，也不把目录查询当作发药或采购确认。",
          ]}
          tableHeaders={
            inventoryTab === "价格与服务"
              ? ["项目", "单位", "状态", "来源"]
              : ["单据", "库位 / 批次", "数量", "状态"]
          }
        />
      )}

      {inventoryTab === "药品资料" && (
        <>
          <form
            aria-label="药品搜索"
            className="drug-search"
            onSubmit={(event) => void submitSearch(event)}
          >
            <label>
              药品名称、通用名或别名
              <input
                autoComplete="off"
                name="drug-search"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="例如：阿莫西林"
                type="search"
                value={query}
              />
            </label>
            <Button
              disabled={state === "loading"}
              type="submit"
              variant="primary"
            >
              {state === "loading" ? "正在查询…" : "搜索药品"}
            </Button>
          </form>

          <section aria-label="目录概览" className="drug-kpi-grid">
            <article className="drug-kpi">
              <span>目录药品</span>
              <div>
                <strong>{catalogCountLabel}</strong>
                <StatusBadge tone={state === "ready" ? "info" : "neutral"}>
                  {state === "ready" ? "目录只读" : "未聚合"}
                </StatusBadge>
              </div>
            </article>
            <article className="drug-kpi">
              <span>低库存</span>
              <div>
                <strong>未聚合</strong>
                <StatusBadge tone="neutral">批次未接入</StatusBadge>
              </div>
            </article>
            <article className="drug-kpi">
              <span>近效期</span>
              <div>
                <strong>未聚合</strong>
                <StatusBadge tone="neutral">批次未接入</StatusBadge>
              </div>
            </article>
            <article className="drug-kpi">
              <span>隔离/过期</span>
              <div>
                <strong>未聚合</strong>
                <StatusBadge tone="warning">禁止发药须走库存事务</StatusBadge>
              </div>
            </article>
          </section>

          {error && (
            <section className="drug-catalog-error" role="alert">
              <strong>药品目录暂不可用</strong>
              <span>{error}</span>
            </section>
          )}

          <section
            className={
              showDrugProfile
                ? "drug-catalog-layout drug-catalog-layout--profile"
                : "drug-catalog-layout"
            }
          >
            <div className="drug-catalog-layout__main">
              <Card className="drug-catalog-list-card" title="药品列表">
                {state === "loading" && (
                  <div className="drug-catalog-loading" role="status">
                    正在加载药品目录…
                  </div>
                )}
                {state === "ready" && drugs.length === 0 && (
                  <div className="empty-state empty-state--compact">
                    <span aria-hidden="true" className="empty-check">
                      ·
                    </span>
                    <strong>
                      {query.trim() ? "未找到匹配药品" : "尚未建立药品目录"}
                    </strong>
                    <p>
                      {query.trim()
                        ? "请调整关键词后重试。"
                        : "当前诊所尚无可读取的本地药品目录数据。"}
                    </p>
                  </div>
                )}
                {state === "ready" && drugs.length > 0 && (
                  <ul className="drug-catalog-list">
                    {drugs.map((drug) => (
                      <li key={drug.id}>
                        <div>
                          <strong>{drug.name}</strong>
                          <span>
                            {drug.specification ?? "规格未记录"} ·{" "}
                            {drug.dosageForm ?? "剂型未记录"}
                          </span>
                          <span>
                            来源：
                            {drug.sourceSystem === "LOCAL_MVP"
                              ? "本地 MVP 目录"
                              : drug.sourceSystem}{" "}
                            · 更新于：{formatDateTime(drug.updatedAt)}
                          </span>
                        </div>
                        <div className="drug-catalog-list__actions">
                          <StatusBadge tone={drugStatusTone(drug.status)}>
                            {drugStatusLabel(drug.status)}
                          </StatusBadge>
                          <Button
                            onClick={() => void selectDrug(drug.id)}
                            variant="quiet"
                          >
                            查看详情
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <p className="drug-integrity-note">
                <strong>库存完整性</strong>
                库存数量只能通过收货、调拨、盘点、退货或其他可审计事务变更；页面不提供直接修改余额。金额与数量单位使用明确的商品级换算，不推测包装比例。
              </p>
            </div>

            {!showDrugProfile && (
              <div className="drug-catalog-layout__rail">
                <Card className="drug-catalog-detail-card" title="药品详情">
                  {detailState === "loading" && (
                    <div className="drug-catalog-loading" role="status">
                      正在加载药品详情…
                    </div>
                  )}
                  {detailState === "error" && (
                    <div className="drug-catalog-error" role="alert">
                      <strong>无法读取药品详情</strong>
                      <span>{detailError}</span>
                    </div>
                  )}
                  {detailState === "idle" && !selectedDrug && (
                    <div className="empty-state empty-state--compact">
                      <span aria-hidden="true" className="empty-icon">
                        ·
                      </span>
                      <strong>选择一个药品查看详情</strong>
                      <p>
                        详情仅展示目录信息，不包含库存、处方、发药或临床推荐。
                      </p>
                    </div>
                  )}
                </Card>

                <section className="drug-side-card">
                  <h3>FEFO 建议</h3>
                  <div className="empty-state empty-state--compact">
                    <strong>批次推荐未接入</strong>
                    <p>建议只用于库存选择，不影响临床处方推荐。</p>
                  </div>
                </section>

                <section className="drug-side-card">
                  <h3>库存安全状态</h3>
                  <ul className="billing-check-list">
                    <li>
                      <span>负库存策略</span>
                      <StatusBadge tone="neutral">待检查</StatusBadge>
                    </li>
                    <li>
                      <span>近效期 / 过期批次</span>
                      <StatusBadge tone="neutral">批次未接入</StatusBadge>
                    </li>
                    <li>
                      <span>库存事务</span>
                      <StatusBadge tone="warning">本页不开放过账</StatusBadge>
                    </li>
                  </ul>
                </section>
              </div>
            )}
          </section>

          {showDrugProfile && selectedDrug && (
            <section className="drug-profile-stage" aria-label="药品资料维护">
              <header className="drug-profile-stage__header">
                <div>
                  <h3>药品资料维护</h3>
                  <p>统一药品、业务单位与状态；不在此直接修改库存余额。</p>
                </div>
                <StatusBadge tone="neutral">仅查看</StatusBadge>
              </header>

              <div className="drug-profile-stage__grid">
                <div className="drug-profile-stage__main">
                  <section
                    aria-label={`${selectedDrug.name}详情`}
                    className="billing-card drug-profile-card drug-catalog-detail"
                  >
                    <div className="drug-catalog-detail__title">
                      <div>
                        <h3>药品基本资料</h3>
                        <p>{selectedDrug.genericName ?? "通用名未记录"}</p>
                      </div>
                      <StatusBadge tone={drugStatusTone(selectedDrug.status)}>
                        状态：{drugStatusLabel(selectedDrug.status)}
                      </StatusBadge>
                    </div>

                    <div className="drug-profile-field">
                      <span>药品名称 / 编码</span>
                      <p>{selectedDrug.name} · 业务编码未记录</p>
                    </div>
                    <div className="drug-profile-field">
                      <span>规格 / 剂型</span>
                      <p>
                        {selectedDrug.specification ?? "规格未记录"} ·{" "}
                        {selectedDrug.dosageForm ?? "剂型未记录"}
                      </p>
                    </div>
                    <div className="drug-profile-field">
                      <span>生产企业 / 批准文号</span>
                      <p>未记录</p>
                    </div>
                    <div className="drug-profile-field">
                      <span>处方管理 / 启用状态</span>
                      <p>按已批准目录只读展示，本页不能改启用状态。</p>
                    </div>
                    <dl>
                      <div>
                        <dt>规格</dt>
                        <dd>{selectedDrug.specification ?? "未记录"}</dd>
                      </div>
                      <div>
                        <dt>剂型</dt>
                        <dd>{selectedDrug.dosageForm ?? "未记录"}</dd>
                      </div>
                      <div>
                        <dt>分类</dt>
                        <dd>{selectedDrug.category ?? "未分类"}</dd>
                      </div>
                      <div>
                        <dt>基础库存单位</dt>
                        <dd>{selectedDrug.baseStockUnit}</dd>
                      </div>
                      <div>
                        <dt>来源</dt>
                        <dd>
                          {selectedDrug.sourceSystem === "LOCAL_MVP"
                            ? "本地 MVP 目录"
                            : selectedDrug.sourceSystem}
                        </dd>
                      </div>
                      <div>
                        <dt>更新时间</dt>
                        <dd>{formatDateTime(selectedDrug.updatedAt)}</dd>
                      </div>
                    </dl>

                    <section
                      aria-label="库存状态（信息参考）"
                      className="drug-catalog-inventory-status"
                    >
                      <h4>库存状态（信息参考）</h4>
                      {inventoryState === "loading" && (
                        <div className="drug-catalog-loading" role="status">
                          正在读取库存状态…
                        </div>
                      )}
                      {inventoryState === "error" && (
                        <div className="drug-catalog-error" role="alert">
                          <strong>库存状态暂不可用</strong>
                          <span>{inventoryError}</span>
                        </div>
                      )}
                      {inventoryState === "ready" && inventoryStatus && (
                        <>
                          <StatusBadge
                            tone={inventoryStatusTone(inventoryStatus.status)}
                          >
                            {inventoryStatusLabel(inventoryStatus.status)}
                          </StatusBadge>
                          <dl>
                            <div>
                              <dt>状态来源</dt>
                              <dd>
                                {inventoryStatus.source?.label ??
                                  "未接入库存来源"}
                              </dd>
                            </div>
                            <div>
                              <dt>源数据更新时间</dt>
                              <dd>
                                {inventoryStatus.sourceUpdatedAt
                                  ? formatDateTime(
                                      inventoryStatus.sourceUpdatedAt,
                                    )
                                  : "无源数据"}
                              </dd>
                            </div>
                          </dl>
                        </>
                      )}
                      <p className="drug-catalog-detail__notice">
                        库存状态仅说明是否存在可读的运营状态信息，不构成临床建议、患者适用性判断、处方依据、发药确认、库存预留或实时库存承诺。请按独立的临床与发药流程完成确认。
                      </p>
                    </section>
                    <p className="drug-catalog-detail__notice">
                      目录状态仅供药品识别，不构成患者适用性、处方、发药或库存可用性判断。
                    </p>
                    <Button
                      aria-describedby="save-drug-profile-blocked"
                      disabled
                      type="button"
                      variant="primary"
                    >
                      保存药品资料
                    </Button>
                    <p id="save-drug-profile-blocked">
                      无法保存。当前药品目录为只读识别资料，不在此页维护或改库存余额。
                    </p>
                  </section>

                  <section className="billing-card">
                    <h3>采购、库存与发药单位</h3>
                    <div
                      className="drug-unit-table"
                      role="table"
                      aria-label="采购、库存与发药单位"
                    >
                      <div className="drug-unit-table__head" role="row">
                        <span role="columnheader">用途</span>
                        <span role="columnheader">单位 / 换算</span>
                      </div>
                      <div className="drug-unit-table__row" role="row">
                        <span role="cell">采购单位</span>
                        <span role="cell">未记录</span>
                      </div>
                      <div className="drug-unit-table__row" role="row">
                        <span role="cell">基础库存单位</span>
                        <span role="cell">{selectedDrug.baseStockUnit}</span>
                      </div>
                      <div className="drug-unit-table__row" role="row">
                        <span role="cell">发药单位与换算</span>
                        <span role="cell">
                          未接入；须逐药品核验，不自动猜测比例
                        </span>
                      </div>
                    </div>
                    <Button
                      aria-describedby="purchase-entry-blocked"
                      disabled
                      type="button"
                      variant="secondary"
                    >
                      前往采购入库
                    </Button>
                    <p id="purchase-entry-blocked">
                      无法前往。采购入库尚未在本页开放。
                    </p>
                  </section>
                </div>

                <aside
                  className="drug-profile-stage__rail"
                  aria-label="价格与批次"
                >
                  <section className="billing-card">
                    <h3>价格与批次</h3>
                    <div className="drug-profile-field">
                      <span>当前售价（元）</span>
                      <p>未接入价格来源</p>
                    </div>
                    <div className="drug-profile-field">
                      <span>批次管理</span>
                      <p>批次未接入，不在此填写批号或效期。</p>
                    </div>
                    <p className="drug-integrity-note">
                      <strong>历史业务不被重写</strong>
                      已有交易仅停用或关联更正；调价不修改原账单，换算变更需核对在库数量。
                    </p>
                    <Button
                      onClick={clearSelectedDrug}
                      type="button"
                      variant="secondary"
                    >
                      返回药品与库存
                    </Button>
                  </section>

                  <section className="drug-side-card">
                    <h3>FEFO 建议</h3>
                    <div className="empty-state empty-state--compact">
                      <strong>批次推荐未接入</strong>
                      <p>建议只用于库存选择，不影响临床处方推荐。</p>
                    </div>
                  </section>

                  <section className="drug-side-card">
                    <h3>库存安全状态</h3>
                    <ul className="billing-check-list">
                      <li>
                        <span>负库存策略</span>
                        <StatusBadge tone="neutral">待检查</StatusBadge>
                      </li>
                      <li>
                        <span>近效期 / 过期批次</span>
                        <StatusBadge tone="neutral">批次未接入</StatusBadge>
                      </li>
                      <li>
                        <span>库存事务</span>
                        <StatusBadge tone="warning">本页不开放过账</StatusBadge>
                      </li>
                    </ul>
                  </section>
                </aside>
              </div>
            </section>
          )}
        </>
      )}
    </section>
  );
}

function clinicRoleLabel(role: "DOCTOR" | "NURSE" | "CLINIC_ADMIN"): string {
  return (
    {
      DOCTOR: "医生",
      NURSE: "护士",
      CLINIC_ADMIN: "诊所管理员",
    } as const
  )[role];
}

function ClinicAdminPage({
  fontScale,
  onChangeFontScale,
  readiness,
}: {
  fontScale: FontScale;
  onChangeFontScale: (value: FontScale) => void;
  readiness: ClinicalReadiness;
}) {
  const [profileState, setProfileState] = useState<
    "loading" | "ready" | "unavailable"
  >("loading");
  const [profile, setProfile] = useState<ClinicProfileReadResult>();
  const [profileError, setProfileError] = useState<string>();
  const [staffState, setStaffState] = useState<
    "loading" | "ready" | "unavailable"
  >("loading");
  const [staff, setStaff] = useState<StaffRosterView>();
  const [staffError, setStaffError] = useState<string>();
  const [scopeState, setScopeState] = useState<
    "loading" | "ready" | "unavailable"
  >("loading");
  const [capabilityScope, setCapabilityScope] =
    useState<WorkspaceCapabilityScopeReadResult>();
  const [scopeError, setScopeError] = useState<string>();
  const [settingsTab, setSettingsTab] = useState<
    | "诊所管理"
    | "诊所信息"
    | "显示与可读性"
    | "账号与安全"
    | "打印与通知"
    | "AI与录音"
    | "系统连接"
    | "员工"
    | "平台维护"
    | "业务连续性"
  >("诊所管理");

  useEffect(() => {
    let active = true;

    void getClinicProfile()
      .then((result) => {
        if (!active) return;
        setProfile(result);
        setProfileState("ready");
      })
      .catch((requestError) => {
        if (!active) return;
        setProfileError(errorMessage(requestError));
        setProfileState("unavailable");
      });

    void getStaffRoster()
      .then((result) => {
        if (!active) return;
        setStaff(result);
        setStaffState("ready");
      })
      .catch((requestError) => {
        if (!active) return;
        setStaffError(errorMessage(requestError));
        setStaffState("unavailable");
      });

    void getWorkspaceCapabilityScope()
      .then((result) => {
        if (!active) return;
        setCapabilityScope(result);
        setScopeState("ready");
      })
      .catch((requestError) => {
        if (!active) return;
        setScopeError(errorMessage(requestError));
        setScopeState("unavailable");
      });

    return () => {
      active = false;
    };
  }, []);

  const capabilityRows = capabilityScope
    ? [
        {
          label: "药品目录",
          visible: capabilityScope.scope.drugCatalogVisible,
        },
        {
          label: "库存状态",
          visible: capabilityScope.scope.inventoryStatusVisible,
        },
        {
          label: "收费壳",
          visible: capabilityScope.scope.billingShellVisible,
        },
      ]
    : [];

  return (
    <section aria-labelledby="clinic-admin-title" className="clinic-admin-page">
      <header className="clinic-admin-page__header">
        <div>
          <p className="eyebrow">Clinic Admin · Read Only</p>
          <h2 id="clinic-admin-title">诊所管理</h2>
          <p>查看本诊所的基础资料、工作人员投影与工作台模块范围。</p>
        </div>
        <StatusBadge tone="neutral">仅查看 · 03A</StatusBadge>
      </header>

      <nav aria-label="诊所设置分区" className="drug-subnav">
        {(
          [
            "诊所管理",
            "诊所信息",
            "显示与可读性",
            "账号与安全",
            "打印与通知",
            "AI与录音",
            "系统连接",
            "员工",
            "平台维护",
            "业务连续性",
          ] as const
        ).map((tab) => (
          <button
            className={
              settingsTab === tab
                ? "drug-subnav__item drug-subnav__item--active"
                : "drug-subnav__item"
            }
            key={tab}
            onClick={() => setSettingsTab(tab)}
            type="button"
          >
            {tab}
          </button>
        ))}
      </nav>

      {settingsTab === "诊所管理" && (
        <>
          <section className="clinic-admin-grid" aria-label="诊所管理概览">
            <Card title="诊所概览">
              {profileState === "loading" && (
                <div className="clinic-admin-loading" role="status">
                  正在读取诊所资料…
                </div>
              )}
              {profileState === "unavailable" && (
                <div className="clinic-admin-unavailable" role="alert">
                  <strong>诊所资料暂不可用</strong>
                  <span>{profileError}</span>
                </div>
              )}
              {profileState === "ready" &&
                profile?.state === "not-configured" && (
                  <div className="empty-state empty-state--compact">
                    <span aria-hidden="true" className="empty-icon">
                      ·
                    </span>
                    <strong>诊所资料尚未配置</strong>
                    <p>
                      当前只显示配置状态；资料维护将在后续独立切片中受控提供。
                    </p>
                  </div>
                )}
              {profileState === "ready" &&
                profile?.state === "configured" &&
                profile.profile && (
                  <dl className="clinic-admin-details">
                    <div>
                      <dt>诊所名称</dt>
                      <dd>{profile.profile.displayName}</dd>
                    </div>
                    <div>
                      <dt>时区</dt>
                      <dd>{profile.profile.timezone ?? "未记录"}</dd>
                    </div>
                    <div>
                      <dt>联系电话</dt>
                      <dd>{profile.profile.phone ?? "未记录"}</dd>
                    </div>
                    <div>
                      <dt>地址</dt>
                      <dd>{profile.profile.addressText ?? "未记录"}</dd>
                    </div>
                  </dl>
                )}
            </Card>

            <Card title="工作人员">
              {staffState === "loading" && (
                <div className="clinic-admin-loading" role="status">
                  正在读取工作人员投影…
                </div>
              )}
              {staffState === "unavailable" && (
                <div className="clinic-admin-unavailable" role="alert">
                  <strong>工作人员名单暂不可用</strong>
                  <span>{staffError}</span>
                  <span>不会以空名单替代未知的人员来源状态。</span>
                </div>
              )}
              {staffState === "ready" && staff?.state === "empty" && (
                <div className="empty-state empty-state--compact">
                  <span aria-hidden="true" className="empty-icon">
                    ·
                  </span>
                  <strong>尚无可显示的医生或护士</strong>
                  <p>
                    名单只聚合已有成员、岗位与资格投影，不在此创建人员数据。
                  </p>
                </div>
              )}
              {staffState === "ready" && staff?.state === "available" && (
                <ul className="clinic-admin-staff-list">
                  {staff.staff.map((entry) => (
                    <li key={entry.membershipId}>
                      <div>
                        <strong>{entry.displayName ?? "姓名未提供"}</strong>
                        <span>
                          岗位：{entry.roles.map(clinicRoleLabel).join("、")}
                        </span>
                        <span>
                          资格：
                          {entry.qualificationSummary === "physician-confirmed"
                            ? "医师资格已确认"
                            : "未确认医师资格"}
                        </span>
                      </div>
                      <StatusBadge tone="success">在岗</StatusBadge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="能力范围">
              {scopeState === "loading" && (
                <div className="clinic-admin-loading" role="status">
                  正在读取工作台能力范围…
                </div>
              )}
              {scopeState === "unavailable" && (
                <div className="clinic-admin-unavailable" role="alert">
                  <strong>能力范围暂不可用</strong>
                  <span>{scopeError}</span>
                </div>
              )}
              {scopeState === "ready" && capabilityScope && (
                <>
                  <StatusBadge
                    tone={
                      capabilityScope.state === "configured"
                        ? "success"
                        : "warning"
                    }
                  >
                    {capabilityScope.state === "configured"
                      ? "configured"
                      : "implicit-default"}
                  </StatusBadge>
                  <ul className="clinic-admin-capability-list">
                    {capabilityRows.map((capability) => (
                      <li key={capability.label}>
                        <span>{capability.label}</span>
                        <StatusBadge
                          tone={capability.visible ? "success" : "neutral"}
                        >
                          {capability.visible ? "可见" : "隐藏"}
                        </StatusBadge>
                      </li>
                    ))}
                  </ul>
                  <p className="clinic-admin-notice">
                    此范围只决定 UI
                    模块是否显示；不会授予权限、改变临床资格，或影响 AI
                    安全、审计和人工确认。
                  </p>
                </>
              )}
            </Card>
          </section>

          <section aria-labelledby="daily-close-title" className="daily-close">
            <header className="daily-close__header">
              <div>
                <h3 id="daily-close-title">日结与对账</h3>
                <p>
                  核对已过账收费、实收、欠款、退款和差异；结账后使用冲正，不删除历史。本页不展示演示金额，也不把未确认差异自动转为患者欠款。
                </p>
              </div>
              <StatusBadge tone="neutral">日结来源未接入</StatusBadge>
            </header>

            <section className="billing-card daily-close__summary">
              <h3>营业日尚未接入</h3>
              <div className="daily-close__kpis">
                <article>
                  <span>已过账收费</span>
                  <strong>未聚合</strong>
                </article>
                <article>
                  <span>实收</span>
                  <strong>未聚合</strong>
                </article>
                <article>
                  <span>欠款</span>
                  <strong>未聚合</strong>
                </article>
                <article>
                  <span>退款</span>
                  <strong>未聚合</strong>
                </article>
              </div>
              <p>
                诊所时区{" "}
                {profileState === "ready" &&
                profile?.state === "configured" &&
                profile.profile?.timezone
                  ? profile.profile.timezone
                  : "未记录"}{" "}
                · 没有可核对的已过账日结快照
              </p>
            </section>

            <div className="daily-close__stage">
              <section className="billing-card">
                <h3>按支付方式汇总</h3>
                <div
                  className="daily-close-table"
                  role="table"
                  aria-label="按支付方式汇总"
                >
                  <div className="daily-close-table__head" role="row">
                    <span role="columnheader">支付方式</span>
                    <span role="columnheader">笔数</span>
                    <span role="columnheader">应收</span>
                    <span role="columnheader">实收</span>
                    <span role="columnheader">差异</span>
                  </div>
                  <div className="empty-state empty-state--compact">
                    <strong>暂无已过账支付方式汇总</strong>
                    <p>
                      不会在此页出示演示笔数、应收、实收或差异金额。金额使用明确的小数语义，不估算经营收入。
                    </p>
                  </div>
                </div>
              </section>

              <section className="billing-card">
                <h3>欠款与退款</h3>
                <div className="empty-state empty-state--compact">
                  <strong>暂无已过账欠款或退款</strong>
                  <p>
                    不会在此页出示演示患者、欠款或退款金额。退款与冲正须走可审计经营事务。
                  </p>
                </div>
              </section>
            </div>

            <section className="dispense-print-policy">
              <strong>！ 差异须授权确认，不自动转为患者欠款</strong>
              <p>
                系统记录与实际清点不一致时，须填写原因并由授权人员确认后写入审计。当前没有可确认的日结差异。
              </p>
              <Button
                aria-describedby="confirm-difference-blocked"
                disabled
                type="button"
                variant="primary"
              >
                确认差异并记录审计
              </Button>
              <p id="confirm-difference-blocked">
                无法确认差异。日结来源未接入，本页不开放过账或冲正。
              </p>
            </section>

            <section className="billing-card daily-close__confirm">
              <div>
                <h3>日结确认</h3>
                <p>
                  确认后生成不可删除的日结记录；后续更正通过冲正或补正关联原记录。
                </p>
                <StatusBadge tone="warning">日结未开放</StatusBadge>
              </div>
              <div className="daily-close__confirm-actions">
                <Button
                  aria-describedby="complete-close-blocked"
                  disabled
                  type="button"
                  variant="primary"
                >
                  完成日结
                </Button>
                <p id="complete-close-blocked">
                  无法完成日结。没有已过账收费汇总可供结账。
                </p>
              </div>
            </section>
          </section>

          <p className="clinic-admin-page__notice">
            此页面不提供人员创建、邀请、角色管理、资格修改、诊所资料写入或能力范围写入。
          </p>
        </>
      )}

      {settingsTab === "诊所信息" && (
        <PendingFeaturePanel
          actionLabel="提交资料复核"
          blockedReason="无法写入诊所资料。基础资料以只读投影为准，维护须走后续受控切片。"
          emptyBody="不在此页编辑诊所名称、地址或联系方式。当前可见摘要仍在「诊所管理」。"
          emptyTitle="诊所资料写入未开放"
        />
      )}

      {settingsTab === "显示与可读性" && (
        <section className="patient-panel">
          <h3>显示与可读性</h3>
          <p>三档字号可随时切换，布局保持可读。默认大号，适合诊间快速扫读。</p>
          <FontScaleToggle onChange={onChangeFontScale} value={fontScale} />
          <p>当前字号：{fontScaleLabel(fontScale)}。</p>
          <div className="font-scale-samples">
            <article>
              <strong>标准</strong>
              <p>适合桌面密集核对。</p>
            </article>
            <article>
              <strong>大号</strong>
              <p>默认。适合诊间快速扫读。</p>
            </article>
            <article>
              <strong>特大</strong>
              <p>适合远距离或低视力核对。</p>
            </article>
          </div>
        </section>
      )}

      {settingsTab === "账号与安全" && (
        <PendingFeaturePanel
          actionLabel="复核登录方式"
          blockedReason="无法复核登录方式。身份提供方与会话策略未在本页开放写入。"
          emptyBody="不在此页收集口令，也不把诊所人员登录做成可猜测的本地账号表单。"
          emptyTitle="账号与安全策略只读"
          notes={["敏感读取、权限变更与导出均需审计。本页不保存长期特权凭据。"]}
        />
      )}

      {settingsTab === "打印与通知" && (
        <PendingFeaturePanel
          actionLabel="测试打印与通知"
          blockedReason="无法测试。打印与通知是可降级能力，失败不得回滚已过账记录。"
          emptyBody="不展示演示模板或通知名单。打印失败不得撤销发药或收费。"
          emptyTitle="打印与通知通道未接入"
        />
      )}

      {settingsTab === "AI与录音" && (
        <section className="patient-panel">
          <h3>AI 与录音</h3>
          <p>环境录音默认关闭。AI 输出是协助，不能签署病历或处方。</p>
          <ul className="billing-check-list">
            <li>
              <span>环境录音</span>
              <StatusBadge tone="neutral">默认关闭</StatusBadge>
            </li>
            <li>
              <span>转写 / ASR</span>
              <StatusBadge tone="warning">未接入 · 可降级</StatusBadge>
            </li>
            <li>
              <span>临床 AI 草稿</span>
              <StatusBadge tone="warning">须医生显式确认</StatusBadge>
            </li>
          </ul>
          <Button disabled type="button" variant="primary">
            开启环境录音
          </Button>
          <p>
            录音、ASR 或知识服务失败时，不阻断手工病历、处方确认、收费或发药。
          </p>
        </section>
      )}

      {settingsTab === "系统连接" && (
        <section className="patient-panel">
          <h3>系统连接</h3>
          <p>只显示已检查到的连接状态，不把未接入系统标成正常。</p>
          <ul className="billing-check-list">
            <li>
              <span>临床平台 / FHIR</span>
              <FoundationStatus state={readiness} />
            </li>
            <li>
              <span>经营 / 库存来源</span>
              <StatusBadge tone="warning">未接入</StatusBadge>
            </li>
            <li>
              <span>知识引擎</span>
              <StatusBadge tone="warning">未接入</StatusBadge>
            </li>
            <li>
              <span>录音 / ASR</span>
              <StatusBadge tone="warning">未接入</StatusBadge>
            </li>
          </ul>
          <p className="patient-privacy-note">
            外部依赖失败时保留手工接诊路径。本页不伪装 ERP 或知识服务可用。
          </p>
        </section>
      )}

      {settingsTab === "员工" && (
        <PendingFeaturePanel
          actionLabel="复核岗位范围"
          blockedReason="无法写入岗位或资格。人员创建、资格修改与范围写入不在本页开放。"
          emptyBody="工作人员名单仍以诊所管理只读投影为准。本页不新增人员。"
          emptyTitle="员工写入未开放"
          notes={[
            "SOLO 模式允许合格医生完成日常操作，但不把医师确认转给护士。",
          ]}
        />
      )}

      {settingsTab === "平台维护" && (
        <section className="patient-panel">
          <h3>平台维护</h3>
          <p>平台租户开通与员工邀请须独立授权，不在诊所日常页执行。</p>
          <label>
            受邀人姓名
            <input disabled placeholder="未开放" />
          </label>
          <label>
            受邀人邮箱
            <input disabled placeholder="未开放" />
          </label>
          <Button disabled type="button" variant="primary">
            发送邀请
          </Button>
          <p>无法发送邀请。邀请、角色授予与资格确认不在此页开放。</p>
          <div className="patient-block-note patient-block-note--danger">
            <strong>平台管理已阻断</strong>
            <p>不出示跨租户名单，也不把诊所管理员提升为平台管理员。</p>
          </div>
        </section>
      )}

      {settingsTab === "业务连续性" && (
        <PendingFeaturePanel
          actionLabel="查看连续性预案"
          blockedReason="无法查看可执行预案。备份、恢复与演练记录须走独立运维路径。"
          emptyBody="临床接诊在 AI、打印或经营来源降级时仍可手工继续。本页不展示未验证的恢复结果。"
          emptyTitle="业务连续性记录未接入"
          notes={["不得把未演练的恢复能力标成已验证。"]}
        />
      )}
    </section>
  );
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

function AiAssistant({
  encounter,
  onApply,
}: {
  encounter: EncounterSummary;
  onApply: (
    aiDraftId: string,
    expectedDraftVersion: number,
    candidate: AiDraftCandidate,
  ) => Promise<void>;
}) {
  const [syntheticNarrative, setSyntheticNarrative] = useState("");
  const [draft, setDraft] = useState<AiDraft>();
  const [candidate, setCandidate] = useState<AiDraftCandidate>();
  const [working, setWorking] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState<string>();
  const idempotencyKeys = useRef(new Map<string, string>());

  useEffect(() => {
    let active = true;
    setDraft(undefined);
    setCandidate(undefined);
    setSyntheticNarrative("");
    setError(undefined);
    setRestoring(true);

    void getPendingAiDraft(encounter.id)
      .then((pendingDraft) => {
        if (!active) return;
        if (!pendingDraft) return;
        setDraft(pendingDraft);
        setCandidate(pendingDraft.candidate);
      })
      .catch((requestError) => {
        if (!active) return;
        setError(`未能恢复当前接诊的 AI 候选：${errorMessage(requestError)}`);
      })
      .finally(() => {
        if (active) setRestoring(false);
      });

    return () => {
      active = false;
    };
  }, [encounter.id]);

  async function generate() {
    if (!syntheticNarrative.trim().startsWith("Synthetic test only:")) {
      setError("本阶段只允许以 Synthetic test only: 开头的合成测试数据。");
      return;
    }
    setWorking(true);
    setError(undefined);
    try {
      const generated = await generateAiDraft(
        encounter.id,
        syntheticNarrative.trim(),
        getStableKey(
          idempotencyKeys.current,
          "ai-generate",
          `ai-generate:${encounter.id}:${syntheticNarrative.trim()}`,
        ),
      );
      setDraft(generated);
      setCandidate(generated.candidate);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function review(action: "ACCEPTED" | "MODIFIED" | "REJECTED") {
    if (!draft || !candidate) return;
    setWorking(true);
    setError(undefined);
    try {
      const reviewed = await reviewAiDraft(
        encounter.id,
        draft.id,
        {
          action,
          expectedDraftVersion: draft.version,
          ...(action === "REJECTED" ? { reasonCode: "doctor_rejected" } : {}),
          ...(action === "MODIFIED" ? { modifiedCandidate: candidate } : {}),
        },
        getStableKey(
          idempotencyKeys.current,
          "ai-review",
          `ai-review:${draft.id}:${action}:${JSON.stringify(candidate)}`,
        ),
      );
      setDraft(reviewed);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function apply() {
    if (!draft || !candidate) return;
    setWorking(true);
    setError(undefined);
    try {
      await onApply(draft.id, draft.version, candidate);
      setDraft((current) =>
        current ? { ...current, reviewState: current.reviewState } : current,
      );
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  const reviewable = draft?.reviewState === "PENDING_REVIEW";
  const applicable =
    draft?.reviewState === "ACCEPTED" || draft?.reviewState === "MODIFIED";

  return (
    <section className="ai-assistant" aria-labelledby="ai-assistant-title">
      <div className="ai-assistant__header">
        <span aria-hidden="true" className="ai-assistant__mark">
          ✦
        </span>
        <div>
          <p className="eyebrow">AI 草稿 · 待医生审阅</p>
          <h2 id="ai-assistant-title">AI 病历整理候选</h2>
          <p className="ai-assistant__guidance">
            仅可提交合成测试数据。AI
            只整理已提供的事实，不提供诊断、处方、治疗或剂量建议。请审核后再显式应用到手工病历草稿。
          </p>
        </div>
        <StatusBadge tone="warning">仅候选 · 不会自动写入病历</StatusBadge>
      </div>
      <p className="ai-assistant__evidence">
        参考依据未生成 · 来源与版本可在审核后查看
      </p>
      <label>
        合成测试叙述
        <textarea
          disabled={working}
          onChange={(event) => setSyntheticNarrative(event.target.value)}
          placeholder="Synthetic test only: patient reports cough for two days; no medication information provided."
          rows={3}
          value={syntheticNarrative}
        />
      </label>
      <div className="ai-assistant__actions">
        <Button
          disabled={working || restoring || !syntheticNarrative.trim()}
          onClick={generate}
          type="button"
          variant="secondary"
        >
          {working
            ? "正在生成候选…"
            : restoring
              ? "正在恢复候选…"
              : "生成 AI 候选"}
        </Button>
      </div>
      {restoring && (
        <p className="ai-assistant__status" role="status">
          正在恢复当前接诊的 AI 候选…
        </p>
      )}
      {draft && candidate && (
        <div className="ai-assistant__candidate">
          <p className="ai-assistant__status" role="status">
            当前状态：
            {draft.reviewState === "PENDING_REVIEW"
              ? "等待医生审核"
              : draft.reviewState}
            。正式病历状态：blocked。
          </p>
          <label>
            候选：主诉与现病史
            <textarea
              disabled={!reviewable || working}
              onChange={(event) =>
                setCandidate({
                  ...candidate,
                  subjective: event.target.value || null,
                })
              }
              rows={3}
              value={candidate.subjective ?? ""}
            />
          </label>
          <label>
            候选：客观检查
            <textarea
              disabled={!reviewable || working}
              onChange={(event) =>
                setCandidate({
                  ...candidate,
                  objective: event.target.value || null,
                })
              }
              rows={3}
              value={candidate.objective ?? ""}
            />
          </label>
          {candidate.limitations.length > 0 && (
            <div className="ai-assistant__limitations">
              <strong>需要医生确认的限制：</strong>
              <ul>
                {candidate.limitations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="ai-assistant__actions">
            <Button
              disabled={!reviewable || working}
              onClick={() => void review("ACCEPTED")}
              type="button"
              variant="secondary"
            >
              接受候选
            </Button>
            <Button
              disabled={!reviewable || working}
              onClick={() => void review("MODIFIED")}
              type="button"
              variant="secondary"
            >
              修改后接受
            </Button>
            <Button
              disabled={!reviewable || working}
              onClick={() => void review("REJECTED")}
              type="button"
              variant="secondary"
            >
              拒绝候选
            </Button>
            <Button
              disabled={!applicable || working}
              onClick={() => void apply()}
              type="button"
              variant="primary"
            >
              显式应用到病历草稿
            </Button>
          </div>
        </div>
      )}
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
    </section>
  );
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

  async function applyAiCandidate(
    aiDraftId: string,
    expectedDraftVersion: number,
    candidate: AiDraftCandidate,
  ): Promise<void> {
    if (draftLoadState !== "ready") {
      throw new Error("请先成功恢复当前接诊草稿，再应用 AI 候选。");
    }
    const nextSubjective = candidate.subjective ?? subjective.trim();
    const nextObjective = candidate.objective ?? objective.trim();
    const payload = {
      ...(nextSubjective ? { subjective: nextSubjective } : {}),
      ...(nextObjective ? { objective: nextObjective } : {}),
      ...(assessment.trim() ? { assessment: assessment.trim() } : {}),
      ...(plan.trim() ? { plan: plan.trim() } : {}),
      ...(savedVersion !== undefined ? { expectedVersion: savedVersion } : {}),
    };
    setWorking(true);
    setError(undefined);
    try {
      const note = await applyAiDraftToNoteDraft(
        encounter.id,
        aiDraftId,
        expectedDraftVersion,
        payload,
        getStableKey(
          idempotencyKeys.current,
          "ai-apply",
          `ai-apply:${encounter.id}:${aiDraftId}:${expectedDraftVersion}:${JSON.stringify(payload)}`,
        ),
      );
      setSubjective(note.subjective ?? "");
      setObjective(note.objective ?? "");
      setAssessment(note.assessment ?? "");
      setPlan(note.plan ?? "");
      setSavedVersion(note.version);
      onWorkflowState("saved");
    } finally {
      setWorking(false);
    }
  }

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
      <div className="note-composer">
        <div className="manual-note__header">
          <div>
            <h2 id="manual-note-title">手工病历（草稿）</h2>
            <p className="manual-note__lede">
              请根据患者情况完成病历。必要时可参考右侧信息与 AI 草稿，AI
              内容不会自动写入。
            </p>
          </div>
          <StatusBadge tone="neutral">仅草稿 · 医生签署未启用</StatusBadge>
        </div>
        <p className="manual-note__guidance">
          仅记录医护人员手工输入内容。保存前服务端会校验当前
          Encounter、诊所范围、临床角色和审计存储；任一控制未配置时，系统会拒绝保存而不会降级落地。
        </p>
        <form className="manual-note__form" onSubmit={saveDraft}>
          <div className="soap-field soap-field--s">
            <span aria-hidden="true" className="soap-field__letter">
              S
            </span>
            <label className="soap-field__body" htmlFor="note-subjective">
              主诉与现病史
              <textarea
                disabled={draftLoadState !== "ready"}
                id="note-subjective"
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
          </div>
          <div className="soap-field soap-field--o">
            <span aria-hidden="true" className="soap-field__letter">
              O
            </span>
            <label className="soap-field__body" htmlFor="note-objective">
              客观检查
              <textarea
                disabled={draftLoadState !== "ready"}
                id="note-objective"
                name="objective"
                onChange={(event) => {
                  setObjective(event.target.value);
                  onWorkflowState("unsaved");
                }}
                rows={3}
                value={objective}
              />
            </label>
          </div>
          <div className="soap-field soap-field--a">
            <span aria-hidden="true" className="soap-field__letter">
              A
            </span>
            <label className="soap-field__body" htmlFor="note-assessment">
              临床评估
              <textarea
                disabled={draftLoadState !== "ready"}
                id="note-assessment"
                name="assessment"
                onChange={(event) => {
                  setAssessment(event.target.value);
                  onWorkflowState("unsaved");
                }}
                rows={3}
                value={assessment}
              />
            </label>
          </div>
          <div className="soap-field soap-field--p">
            <span aria-hidden="true" className="soap-field__letter">
              P
            </span>
            <label className="soap-field__body" htmlFor="note-plan">
              处置计划
              <textarea
                disabled={draftLoadState !== "ready"}
                id="note-plan"
                name="plan"
                onChange={(event) => {
                  setPlan(event.target.value);
                  onWorkflowState("unsaved");
                }}
                rows={3}
                value={plan}
              />
            </label>
          </div>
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
            <span>将当前内容保存为草稿，稍后可继续编辑。</span>
            <Button
              aria-describedby="formal-note-blocked"
              disabled
              type="button"
              variant="secondary"
            >
              确认正式病历
            </Button>
            <span id="formal-note-blocked">
              无法确认正式病历。未记录过敏史，且医生签署尚未启用。
            </span>
          </div>
        </form>
      </div>
      <AiAssistant encounter={encounter} onApply={applyAiCandidate} />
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
      label: "诊断确认",
      detail: "Not available / Pending implementation",
      tone: "neutral" as const,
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
            <div className="patient-safety-header__identity">
              <span aria-hidden="true" className="patient-avatar">
                <NavPatientIcon />
              </span>
              <h2 id="patient-safety-header-title">
                {workspace.patient.displayName}
              </h2>
              <p className="patient-safety-header__meta">
                {genderLabel(workspace.patient.gender)}{" "}
                {patientAge(workspace.patient.birthDate)}
              </p>
              <span
                className="patient-safety-header__divider"
                aria-hidden="true"
              >
                |
              </span>
              <p className="patient-safety-header__meta">
                患者号 {workspace.patient.patientNumber ?? "未记录"}
              </p>
              <span
                className="patient-safety-header__divider"
                aria-hidden="true"
              >
                |
              </span>
              <StatusBadge tone="warning">身份确认记录：未记录</StatusBadge>
              <span
                className="patient-safety-header__divider"
                aria-hidden="true"
              >
                |
              </span>
              <StatusBadge tone="warning">过敏史：未建立</StatusBadge>
              <p className="patient-safety-header__hint">请在问诊中尽快确认</p>
            </div>
            <div className="patient-visit-chip">
              <span>本次就诊</span>
              <strong>
                {formatDateTime(workspace.currentEncounter.startedAt)} ·{" "}
                {encounterStatusLabel(workspace.currentEncounter.status)}
              </strong>
            </div>
          </section>

          <nav aria-label="诊疗流程状态" className="visit-stepper-wrap">
            <ol className="visit-stepper">
              {taskRows.map((task, index) => (
                <li
                  className={`visit-stepper__item visit-stepper__item--${task.tone}`}
                  key={task.label}
                >
                  <span aria-hidden="true" className="visit-stepper__index">
                    {task.tone === "success" ? "✓" : index + 1}
                  </span>
                  <div>
                    <span>{task.label}</span>
                    <StatusBadge tone={task.tone}>{task.detail}</StatusBadge>
                  </div>
                </li>
              ))}
            </ol>
          </nav>
        </>
      )}

      <div className="workspace-stage">
        <div className="workspace-stage__main">
          <ManualNoteDraft
            encounter={encounter}
            onWorkflowState={setDraftWorkflowState}
          />
        </div>

        {workspaceState === "ready" && workspace && (
          <aside className="workspace-stage__rail" aria-label="患者侧栏">
            <section className="workspace-rail-card">
              <header>
                <h3>患者信息</h3>
              </header>
              <dl className="patient-safety-header__details">
                <div>
                  <dt>性别 / 年龄</dt>
                  <dd>
                    {genderLabel(workspace.patient.gender)} ·{" "}
                    {workspace.patient.birthDate ?? "未记录"} ·{" "}
                    {patientAge(workspace.patient.birthDate)}
                  </dd>
                </div>
                <div>
                  <dt>患者号</dt>
                  <dd>{workspace.patient.patientNumber ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>当前诊所</dt>
                  <dd>{workspace.clinicId}</dd>
                </div>
                <div>
                  <dt>就诊类型</dt>
                  <dd>门诊 Direct Encounter</dd>
                </div>
                <div>
                  <dt>当前 Encounter</dt>
                  <dd>Encounter/{workspace.currentEncounter.id}</dd>
                </div>
                <div>
                  <dt>病历草稿</dt>
                  <dd>{draftWorkflowLabel(draftWorkflowState)}</dd>
                </div>
                <div>
                  <dt>当前操作身份</dt>
                  <dd>未记录</dd>
                </div>
              </dl>
              <p className="patient-safety-header__notice">
                当前数据来自受范围保护的临床来源；身份人工确认目前没有可展示的持久化记录。
              </p>
            </section>

            <section className="workspace-rail-card">
              <header>
                <h3>生命体征</h3>
                <span>未测量</span>
              </header>
              <dl className="vital-grid">
                <div>
                  <dt>体温</dt>
                  <dd>未记录</dd>
                </div>
                <div>
                  <dt>血压</dt>
                  <dd>未记录</dd>
                </div>
                <div>
                  <dt>心率</dt>
                  <dd>未记录</dd>
                </div>
                <div>
                  <dt>血氧</dt>
                  <dd>未记录</dd>
                </div>
              </dl>
            </section>

            <section className="workspace-rail-card workspace-rail-card--warning">
              <header>
                <h3>过敏史</h3>
                <StatusBadge tone="warning">未建立</StatusBadge>
              </header>
              <p>
                请在问诊中询问并记录药物、食物及其他过敏史。缺少过敏史不阻止开始接诊，但开方前必须完成安全核对。
              </p>
            </section>

            <section className="workspace-rail-card workspace-rail-card--safety">
              <header>
                <h3>临床安全引擎</h3>
                <span>待检查</span>
              </header>
              <ul className="safety-pending-list">
                <li>
                  <strong>过敏史未记录</strong>
                  <span>开方前须确认过敏史。</span>
                  <StatusBadge tone="warning">需要处理</StatusBadge>
                </li>
                <li>
                  <strong>肝肾功能、相互作用、剂量</strong>
                  <span>尚未接入可核对的检查与用药上下文。</span>
                  <StatusBadge tone="neutral">待检查</StatusBadge>
                </li>
              </ul>
            </section>

            <section className="workspace-rail-card">
              <header>
                <h3>历史就诊记录</h3>
              </header>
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
            </section>
          </aside>
        )}
      </div>

      {workspaceState === "ready" && workspace && (
        <section
          aria-labelledby="recording-review-title"
          className="recording-review"
        >
          <header className="recording-review__header">
            <div>
              <h3 id="recording-review-title">录音与转写复核</h3>
              <p>
                原始转写、说话人和低置信度内容先复核，再生成可追溯的 AI 草稿。
              </p>
            </div>
            <StatusBadge tone="neutral">录音未开始</StatusBadge>
          </header>

          <section className="recording-patient">
            <div>
              <strong>{workspace.patient.displayName}</strong>
              <p>
                {genderLabel(workspace.patient.gender)} ·{" "}
                {patientAge(workspace.patient.birthDate)} · 患者号{" "}
                {workspace.patient.patientNumber ?? "未记录"} · 本次就诊{" "}
                {formatDateTime(workspace.currentEncounter.startedAt)}
              </p>
            </div>
            <div className="recording-patient__tags">
              <StatusBadge tone="warning">身份确认未记录</StatusBadge>
              <StatusBadge tone="neutral">告知与同意：未记录</StatusBadge>
              <span>拒绝录音不影响手工接诊</span>
            </div>
          </section>

          <section className="recording-controls" aria-label="录音控制">
            <div>
              <strong>■ 未开始</strong>
              <p>环境录音默认关闭。音频将在授权保留期后自动到期。</p>
            </div>
            <div className="recording-controls__actions">
              <Button disabled type="button" variant="secondary">
                ▶ 回放
              </Button>
              <Button disabled type="button" variant="secondary">
                删除音频
              </Button>
              <Button
                aria-describedby="recording-unavailable"
                disabled
                type="button"
                variant="primary"
              >
                开始录音
              </Button>
            </div>
          </section>
          <p id="recording-unavailable" className="recording-unavailable">
            录音、ASR
            与转写服务未接入。失败时不阻断手工病历、处方确认、收费或发药。
          </p>

          <div className="recording-review__grid">
            <section className="prescription-card">
              <header className="prescription-card__header">
                <h4>转写原文</h4>
                <StatusBadge tone="neutral">0 处需复核</StatusBadge>
              </header>
              <div className="empty-state empty-state--compact">
                <strong>暂无转写</strong>
                <p>
                  每条抽取事实保留说话人、时间戳、原文 span
                  与置信度。无法确认的内容保持未知，不自动补全。
                </p>
              </div>
              <p className="prescription-card__note">
                本页不展示演示对白或低置信度样例。
              </p>
            </section>

            <div className="recording-review__rail">
              <section className="prescription-card">
                <header className="prescription-card__header">
                  <h4>抽取事实</h4>
                </header>
                <div className="empty-state empty-state--compact">
                  <strong>尚未抽取</strong>
                  <p>没有转写时不生成主诉、过敏或肾功能事实。</p>
                </div>
              </section>
              <section className="recording-ai-draft">
                <h4>✦ AI 病历草稿</h4>
                <p>当前没有可复核的转写，不能生成或确认正式病历。</p>
                <Button disabled type="button" variant="secondary">
                  查看依据
                </Button>
                <div className="recording-ai-draft__actions">
                  <Button disabled type="button" variant="primary">
                    采用到医生草稿
                  </Button>
                  <Button disabled type="button" variant="secondary">
                    拒绝
                  </Button>
                </div>
              </section>
            </div>
          </div>
        </section>
      )}

      {workspaceState === "ready" && workspace && (
        <section
          aria-labelledby="prescription-sign-title"
          className="prescription-sign"
        >
          <header className="prescription-sign__header">
            <div>
              <h3 id="prescription-sign-title">处方安全签署</h3>
              <p>
                医生检查处方草稿、患者上下文和确定性 Safety Engine
                结果后显式签署。
              </p>
            </div>
            <StatusBadge tone="danger">签署已阻断</StatusBadge>
          </header>

          <div className="prescription-sign__grid">
            <section className="prescription-card">
              <header className="prescription-card__header">
                <h4>处方草稿</h4>
                <StatusBadge tone="info">DRAFT</StatusBadge>
              </header>
              <div
                className="prescription-table"
                role="table"
                aria-label="处方草稿"
              >
                <div className="prescription-table__head" role="row">
                  <span role="columnheader">药品</span>
                  <span role="columnheader">剂量与用法</span>
                  <span role="columnheader">疗程</span>
                </div>
                <div className="empty-state empty-state--compact">
                  <strong>暂无处方草稿</strong>
                  <p>
                    AI
                    只能生成处方候选；通用保存按钮不会签署正式处方。本页不出示演示药品或剂量。
                  </p>
                </div>
              </div>
              <p className="prescription-card__note">
                参考依据未生成。知识快照与规则版本可在安全检查运行后追溯。
              </p>
            </section>

            <section className="prescription-card">
              <header className="prescription-card__header">
                <h4>临床安全引擎</h4>
                <span>尚未运行</span>
              </header>
              <ul className="prescription-check-list">
                <li>
                  <span>过敏史</span>
                  <StatusBadge tone="warning">未确认</StatusBadge>
                </li>
                <li>
                  <span>肾功能 / 肝功能</span>
                  <StatusBadge tone="neutral">待检查</StatusBadge>
                </li>
                <li>
                  <span>相互作用 / 重复治疗</span>
                  <StatusBadge tone="neutral">待检查</StatusBadge>
                </li>
                <li>
                  <span>剂量、途径、频次、疗程</span>
                  <StatusBadge tone="neutral">待检查</StatusBadge>
                </li>
                <li>
                  <span>医师签署资格</span>
                  <StatusBadge tone="warning">医生签署尚未启用</StatusBadge>
                </li>
              </ul>
              <p className="prescription-card__note">
                缺少必要上下文时系统拒绝猜测，不能通过关闭功能开关绕过。
              </p>
            </section>
          </div>

          <div className="prescription-sign__footer">
            <div>
              <strong>无法签署处方</strong>
              <p id="prescription-sign-blocked">
                阻断原因：处方签署未启用，过敏史未建立，且确定性安全检查尚未对本页处方草稿运行。请补充患者信息并完成安全核对后再签署。
              </p>
              <p>签署时将记录医生、资格、版本、证据、安全结果与审计。</p>
            </div>
            <Button
              aria-describedby="prescription-sign-blocked"
              disabled
              type="button"
              variant="secondary"
            >
              医生签署处方
            </Button>
          </div>
        </section>
      )}

      {workspaceState === "ready" && workspace && (
        <section
          aria-labelledby="evidence-safety-title"
          className="prescription-sign"
        >
          <header className="prescription-sign__header">
            <div>
              <h3 id="evidence-safety-title">依据与安全检查</h3>
              <p>
                临床建议须带证据出处。本区不是 Safety Engine
                运行结果，也不把空检查当作已通过。
              </p>
            </div>
            <StatusBadge tone="warning">检查未运行</StatusBadge>
          </header>
          <div className="prescription-sign__grid">
            <section className="prescription-card">
              <header className="prescription-card__header">
                <h4>参考依据</h4>
                <StatusBadge tone="neutral">未生成</StatusBadge>
              </header>
              <div className="empty-state empty-state--compact">
                <strong>暂无知识依据</strong>
                <p>
                  不把演示文献或未审知识当作正式证据。缺少出处时系统应拒绝猜测。
                </p>
              </div>
              <Button disabled type="button" variant="secondary">
                打开证据出处
              </Button>
            </section>
            <section className="prescription-card">
              <header className="prescription-card__header">
                <h4>确定性安全检查</h4>
                <span>尚未对本页候选运行</span>
              </header>
              <ul className="prescription-check-list">
                <li>
                  <span>过敏 / 禁忌</span>
                  <StatusBadge tone="neutral">未运行</StatusBadge>
                </li>
                <li>
                  <span>相互作用 / 重复治疗</span>
                  <StatusBadge tone="neutral">未运行</StatusBadge>
                </li>
                <li>
                  <span>剂量、途径、频次、疗程</span>
                  <StatusBadge tone="neutral">未运行</StatusBadge>
                </li>
                <li>
                  <span>肝肾功能 / 妊娠哺乳</span>
                  <StatusBadge tone="neutral">上下文不足</StatusBadge>
                </li>
              </ul>
              <p className="prescription-card__note">
                Safety Engine
                是确定性规则层，不能用提示词绕过。本页不展示演示阻断结果。
              </p>
            </section>
          </div>
        </section>
      )}

      {workspaceState === "ready" && workspace && (
        <section
          aria-labelledby="business-confirm-title"
          className="visit-complete-panel"
        >
          <header className="visit-complete-panel__header">
            <div>
              <h3 id="business-confirm-title">业务状态与确认</h3>
              <p>
                状态变更须人工确认并留下审计。本区说明门槛，不执行签署、发药或收费。
              </p>
            </div>
            <StatusBadge tone="warning">待确认项未聚合</StatusBadge>
          </header>
          <div className="empty-state empty-state--compact">
            <strong>没有可确认的业务状态变更</strong>
            <p>不把页面保存当作医师确认。正式医疗行为仍须医生显式操作。</p>
          </div>
        </section>
      )}

      {workspaceState === "ready" && workspace && (
        <section
          aria-labelledby="visit-complete-title"
          className="visit-complete-panel"
        >
          <header className="visit-complete-panel__header">
            <div>
              <h3 id="visit-complete-title">今日接诊 / 完成就诊</h3>
              <p>核对本次记录并安排随访</p>
            </div>
          </header>

          <div className="visit-complete-panel__grid">
            <div className="visit-complete-panel__main">
              <section className="prescription-card">
                <h4>结束前核对</h4>
                <div
                  className="visit-check-table"
                  role="table"
                  aria-label="结束前核对"
                >
                  <div className="visit-check-table__head" role="row">
                    <span role="columnheader">检查项</span>
                    <span role="columnheader">状态</span>
                  </div>
                  <div className="visit-check-table__row" role="row">
                    <span role="cell">患者身份</span>
                    <span role="cell">未记录；须人工确认后用于本次就诊</span>
                  </div>
                  <div className="visit-check-table__row" role="row">
                    <span role="cell">正式病历</span>
                    <span role="cell">待医生确认</span>
                  </div>
                  <div className="visit-check-table__row" role="row">
                    <span role="cell">处方</span>
                    <span role="cell">按本次实际记录核验</span>
                  </div>
                  <div className="visit-check-table__row" role="row">
                    <span role="cell">账单 / 发药</span>
                    <span role="cell">待核验本次处理结果</span>
                  </div>
                </div>
                <div className="visit-cannot-complete">
                  <strong>当前不能完成</strong>
                  <p id="encounter-complete-blocked">
                    先处理必需事项；服务端核验后，由医生主动确认结束。本页不展示演示完成回执。
                  </p>
                </div>
                <Button
                  onClick={() => {
                    document
                      .getElementById("manual-note-title")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  type="button"
                  variant="primary"
                >
                  返回处理病历
                </Button>
              </section>
            </div>

            <aside className="visit-complete-panel__rail">
              <section className="prescription-card">
                <h4>记录与更正</h4>
                <p>后续更正使用关联流程，不覆盖原始签署内容。</p>
              </section>
              <section className="prescription-card">
                <h4>无处方就诊</h4>
                <p>按实际业务核对，不为了结束就诊强制创建处方或收费。</p>
              </section>
              <section className="prescription-card">
                <h4>完成状态</h4>
                <p>
                  仅在收到正式完成回执后展示。当前没有 Encounter
                  完成回执，打印入口保持关闭。
                </p>
                <Button disabled type="button" variant="secondary">
                  查看 / 打印本次记录
                </Button>
              </section>
            </aside>
          </div>
        </section>
      )}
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
      const confirmation = await confirmPatient(
        patient.id,
        getStableKey(
          idempotencyKeys.current,
          "patient-confirmation",
          `patient-confirmation:${patient.id}`,
        ),
      );
      const encounter = await startEncounter(
        patient.id,
        confirmation.id,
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
      const confirmation = await confirmPatient(
        patient.id,
        getStableKey(
          idempotencyKeys.current,
          "patient-confirmation",
          `patient-confirmation:${patient.id}`,
        ),
      );
      const encounter = await startEncounter(
        patient.id,
        confirmation.id,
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
            <h2 id="quick-visit-title">直接接诊</h2>
            <p className="dialog-lede">
              无需预约。先人工确认患者，再开始本次接诊。
            </p>
            <p className="dialog-guidance">
              先搜索历史患者；系统只给出候选，必须由医护人员人工确认。
            </p>
          </div>
          <div className="dialog-header__tools">
            <span className="soft-pill">无需预约</span>
            <Button aria-label="关闭直接接诊" onClick={onClose} variant="quiet">
              关闭
            </Button>
          </div>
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
          <div className="quick-visit-layout">
            <div className="quick-visit-layout__main">
              <form className="quick-visit-form" onSubmit={findPatients}>
                <section className="quick-visit-card">
                  <h3>1 确认患者</h3>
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
                  <Button disabled={working} type="submit" variant="primary">
                    {working ? "正在处理…" : "搜索历史患者"}
                  </Button>
                </section>

                <section className="quick-visit-card">
                  <h3>2 最小就诊信息</h3>
                  <p className="field-static-label">就诊类型</p>
                  <p className="field-static">门诊 · Direct Encounter</p>
                  <p className="field-static-label">就诊时间</p>
                  <p className="field-static">创建就诊时记录，不依赖预约</p>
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
                  <div className="manual-capability-note">
                    <strong>
                      AI、ASR 或知识服务不可用时，仍可创建就诊并继续手工记录。
                    </strong>
                    <p>仅创建本次就诊，不自动生成诊断、处方、收费或发药。</p>
                  </div>
                </section>
              </form>

              {error && (
                <div className="form-error" role="alert">
                  {error}
                </div>
              )}

              {searched && (
                <section
                  aria-label="患者搜索结果"
                  className="candidate-results"
                >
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
                          {candidate.birthDate
                            ? ` · ${candidate.birthDate}`
                            : ""}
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
            </div>

            <aside className="quick-visit-layout__rail">
              <section className="quick-visit-card">
                <h3>创建检查</h3>
                <ul className="create-check-list">
                  <li>
                    <span>患者已人工确认</span>
                    <StatusBadge tone="warning">待确认</StatusBadge>
                  </li>
                  <li>
                    <span>诊所范围</span>
                    <StatusBadge tone="info">当前诊所</StatusBadge>
                  </li>
                  <li>
                    <span>过敏史</span>
                    <StatusBadge tone="warning">待补录</StatusBadge>
                  </li>
                  <li>
                    <span>重复提交保护</span>
                    <StatusBadge tone="info">提交时生成</StatusBadge>
                  </li>
                </ul>
                <p className="create-check-note">
                  缺少过敏史不阻止开始接诊，但开方前必须完成安全核对。
                </p>
              </section>
              <section className="quick-visit-create">
                <h3>准备创建本次就诊</h3>
                <p>保留创建人、诊所、患者、时间与操作参考编号。</p>
                <p>
                  请先搜索并人工点选「确认并接诊」。系统不会自动合并同名患者。
                </p>
              </section>
            </aside>
          </div>
        )}

        <footer className="quick-visit-footer">
          <p>保存不会自动签署任何临床内容</p>
          <Button onClick={onClose} variant="secondary">
            取消并返回
          </Button>
        </footer>
      </section>
    </div>
  );
}

type LoginStep = "entry" | "account" | "activate";

function LoginShell({
  fontScale,
  onChangeFontScale,
  onClose,
  onStep,
  readiness,
  step,
}: {
  fontScale: FontScale;
  onChangeFontScale: (scale: FontScale) => void;
  onClose: () => void;
  onStep: (step: LoginStep) => void;
  readiness: ClinicalReadiness;
  step: LoginStep;
}) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="login-shell">
      <header className="login-bar">
        <div className="login-bar__brand">
          <span className="brand-symbol">AI</span>
          <span>
            <strong>Clinic OS</strong>
            <small>
              {step === "activate" ? "员工安全登录" : "小诊所工作台"}
            </small>
          </span>
        </div>
        <div className="login-bar__actions">
          {step === "entry" ? (
            <FoundationStatus state={readiness} />
          ) : (
            <StatusBadge tone="neutral">身份服务未接入</StatusBadge>
          )}
          <FontScaleToggle onChange={onChangeFontScale} value={fontScale} />
        </div>
      </header>

      <main className="login-main">
        {step === "entry" && (
          <section className="login-card" aria-labelledby="login-entry-title">
            <span className="login-card__mark" aria-hidden="true">
              AI
            </span>
            <h1 id="login-entry-title">诊所工作台</h1>
            <p>仅限本诊所已授权员工登录</p>
            <Button
              onClick={() => onStep("account")}
              type="button"
              variant="primary"
            >
              进入工作台
            </Button>
            <p>账号由诊所管理员开通。当前未接入生产身份服务。</p>
            <Button onClick={onClose} type="button" variant="quiet">
              返回工作台
            </Button>
          </section>
        )}

        {step === "account" && (
          <section
            className="login-card login-card--form"
            aria-labelledby="login-account-title"
          >
            <h1 id="login-account-title">账号登录</h1>
            <p>使用诊所管理员开通的员工账号</p>
            <form
              className="login-form"
              onSubmit={(event) => event.preventDefault()}
            >
              <label>
                账号
                <input
                  autoComplete="username"
                  name="clinic-account"
                  placeholder="请输入账号"
                  type="text"
                />
              </label>
              <label>
                密码
                <span className="login-password">
                  <input
                    autoComplete="current-password"
                    name="clinic-password"
                    placeholder="请输入密码"
                    type={showPassword ? "text" : "password"}
                  />
                  <button
                    onClick={() => setShowPassword((current) => !current)}
                    type="button"
                  >
                    {showPassword ? "隐藏" : "显示"}
                  </button>
                </span>
              </label>
              <label className="login-check">
                <input disabled type="checkbox" />
                保持本次班次登录
              </label>
              <Button
                aria-describedby="login-blocked"
                disabled
                type="submit"
                variant="primary"
              >
                登录工作台
              </Button>
              <p id="login-blocked">
                无法登录。身份服务、OIDC
                与会话未在此页接入；密码不会被保存或用于授权。
              </p>
            </form>
            <p className="login-safety">！ 共享设备请勿保存密码</p>
            <div className="login-links">
              <Button
                onClick={() => onStep("entry")}
                type="button"
                variant="quiet"
              >
                ← 返回
              </Button>
              <Button
                onClick={() => onStep("activate")}
                type="button"
                variant="quiet"
              >
                激活员工账号
              </Button>
            </div>
          </section>
        )}

        {step === "activate" && (
          <section
            className="login-card login-card--activate"
            aria-labelledby="login-activate-title"
          >
            <h1 id="login-activate-title">激活员工账号</h1>
            <p>邀请制开户 · 仅限诊所已授权员工</p>
            <ol className="login-steps" aria-label="激活步骤">
              <li className="login-steps__item login-steps__item--current">
                <span>1</span> 验证邀请
              </li>
              <li className="login-steps__item">
                <span>2</span> 设置密码
              </li>
              <li className="login-steps__item">
                <span>3</span> 绑定 MFA
              </li>
            </ol>
            <div className="login-invite">
              <strong>尚未收到有效邀请</strong>
              <p>
                不展示演示岗位、诊所或邀请有效期。激活后仍按服务器端诊所成员关系、岗位和专业资格授权。
              </p>
            </div>
            <label>
              验证器名称
              <input
                disabled
                placeholder="未接入，不在此登记设备"
                type="text"
              />
            </label>
            <label>
              输入验证器中的 6 位动态码
              <input
                disabled
                inputMode="numeric"
                placeholder="尚未绑定验证器"
                type="text"
              />
            </label>
            <p className="login-safety">
              <strong>无法使用验证器？</strong>
              联系诊所管理员重置；不会通过短信发送患者相关内容。
            </p>
            <Button
              aria-describedby="activate-blocked"
              disabled
              type="button"
              variant="primary"
            >
              完成激活并进入工作台
            </Button>
            <p id="activate-blocked">
              无法完成激活。邀请、密码与 MFA 均未在此页接入。
            </p>
            <Button
              onClick={() => onStep("account")}
              type="button"
              variant="quiet"
            >
              ← 返回账号登录
            </Button>
          </section>
        )}
      </main>
    </div>
  );
}

export function App() {
  const readiness = useClinicalReadiness();
  const [fontScale, setFontScale] = useFontScale();
  const [quickVisitOpen, setQuickVisitOpen] = useState(false);
  const [loginStep, setLoginStep] = useState<LoginStep | null>(null);
  const [activeNavigation, setActiveNavigation] =
    useState<NavigationId>("今日接诊");
  const [activeVisit, setActiveVisit] = useState<{
    patient: PatientCandidate;
    encounter: EncounterSummary;
  }>();
  const utilityClock = formatUtilityClock();

  function openQuickVisit() {
    setQuickVisitOpen(true);
  }

  if (loginStep) {
    return (
      <LoginShell
        fontScale={fontScale}
        onChangeFontScale={setFontScale}
        onClose={() => setLoginStep(null)}
        onStep={setLoginStep}
        readiness={readiness}
        step={loginStep}
      />
    );
  }

  function showHome() {
    return (
      <>
        <section className="home-hero" aria-label="高频操作">
          <div>
            <h1>早上好，陈医生</h1>
            <p className="home-hero__subtitle">
              Quick Visit 可直接创建
              Encounter，不依赖预约。系统不会依据姓名或手机号自动合并患者。
            </p>
          </div>
          <button
            aria-label="＋ 直接接诊"
            className="direct-visit-cta"
            onClick={openQuickVisit}
            type="button"
          >
            <span>
              <strong>＋ 直接接诊</strong>
              <small>无需预约 · 快速创建本次就诊</small>
            </span>
            <em>开始 →</em>
          </button>
        </section>

        <section aria-label="今日概览" className="metric-grid">
          {homeMetrics.map((metric) => (
            <article
              className={`metric-card metric-card--${metric.tone}`}
              key={metric.label}
            >
              <span>{metric.label}</span>
              <div>
                <strong>{metric.value}</strong>
                <StatusBadge tone={metric.tone}>{metric.hint}</StatusBadge>
              </div>
            </article>
          ))}
        </section>

        <section className="home-board">
          <Card
            action={<StatusBadge tone="info">按接诊开始时间</StatusBadge>}
            className="home-board__table"
            title="今日患者与进行中就诊"
          >
            {activeVisit ? (
              <table className="today-table">
                <thead>
                  <tr>
                    <th>患者</th>
                    <th>阶段</th>
                    <th>风险与确认</th>
                    <th>最近更新</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <strong>{activeVisit.patient.displayName}</strong>
                      <span>
                        {genderLabel(activeVisit.patient.gender)}
                        {activeVisit.patient.birthDate
                          ? ` · ${activeVisit.patient.birthDate}`
                          : ""}
                      </span>
                    </td>
                    <td>
                      {encounterStatusLabel(activeVisit.encounter.status)}
                    </td>
                    <td>
                      <StatusBadge tone="warning">
                        身份确认记录：未记录
                      </StatusBadge>
                    </td>
                    <td>{formatDateTime(activeVisit.encounter.startedAt)}</td>
                    <td>
                      <Button
                        onClick={() => setActiveNavigation("今日接诊")}
                        variant="quiet"
                      >
                        继续接诊 →
                      </Button>
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <div className="empty-state">
                <span aria-hidden="true" className="empty-icon">
                  ＋
                </span>
                <strong>今天还没有接诊记录</strong>
                <p>从“直接接诊”搜索并人工确认患者，或完成最小建档。</p>
              </div>
            )}
            <div className="clinical-note">
              <strong>
                患者身份和过敏史必须由工作人员确认；系统不会依据姓名或手机号自动合并患者。
              </strong>
              <p>Quick Visit 可直接创建 Encounter，不依赖预约流程。</p>
            </div>
          </Card>

          <aside className="home-board__aside">
            <section className="ai-brief" aria-label="AI 交班摘要">
              <h2>✦ AI 交班摘要 · 仅供参考</h2>
              <p>暂无可安全聚合的交班摘要。AI 输出不会自动写入病历。</p>
              <div className="ai-brief__evidence">
                <strong>参考依据未生成</strong>
                <span>来源与版本可在一键内查看</span>
              </div>
            </section>
            <Card title="今日提醒">
              <div className="empty-state empty-state--compact">
                <span aria-hidden="true" className="empty-check">
                  ·
                </span>
                <strong>暂无可安全聚合的待处理事项</strong>
                <p>库存、收费和随访将在各自权威数据源接入后显示。</p>
              </div>
            </Card>
            <section className="degraded-note" aria-label="降级说明">
              <h2>AI 或知识服务不可用？</h2>
              <p>
                不影响手工书写、处方确认、收费和发药。系统将明确显示服务降级状态。
              </p>
            </section>
            <p className="font-scale-hint">
              当前字号：{fontScaleLabel(fontScale)}。可随时切换，布局保持可读。
            </p>
          </aside>
        </section>

        <section className="home-pending-grid" aria-label="预约与随访">
          <Card
            action={<StatusBadge tone="info">可选入口</StatusBadge>}
            title="预约与到诊"
          >
            <div className="empty-state empty-state--compact">
              <strong>暂无预约队列</strong>
              <p>预约与到诊不是创建 Encounter 的前提。可直接接诊，无需预约。</p>
            </div>
            <Button onClick={openQuickVisit} type="button" variant="secondary">
              直接接诊，无需预约
            </Button>
          </Card>
          <Card
            action={<StatusBadge tone="neutral">任务未接入</StatusBadge>}
            title="随访任务"
          >
            <div
              className="pending-feature__table"
              role="table"
              aria-label="随访任务"
            >
              <div className="patient-results-table__head" role="row">
                <span role="columnheader">患者</span>
                <span role="columnheader">任务</span>
                <span role="columnheader">到期</span>
                <span role="columnheader">状态</span>
              </div>
            </div>
            <div className="empty-state empty-state--compact">
              <strong>暂无随访任务或随访记录</strong>
              <p>
                不出示演示随访名单。随访记录须绑定已确认患者，不能当作正式病历。
              </p>
            </div>
            <Button disabled type="button" variant="secondary">
              复核随访记录
            </Button>
          </Card>
        </section>
      </>
    );
  }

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
          {navigation.map((item) => (
            <button
              className={
                activeNavigation === item.id
                  ? "nav-item nav-item--active"
                  : "nav-item"
              }
              key={item.id}
              onClick={() => setActiveNavigation(item.id)}
              type="button"
            >
              <span className="nav-icon-wrap" aria-hidden="true">
                <item.icon />
              </span>
              {item.label}
            </button>
          ))}
        </nav>
        <div className="foundation-label">
          <span>医生端 · SOLO 模式</span>
          <span>Patient Slice v0.2</span>
        </div>
      </aside>

      <div className="workspace-pane">
        <header className="utility-bar">
          <div className="utility-bar__status" aria-live="polite">
            <FoundationStatus state={readiness} />
          </div>
          <FontScaleToggle onChange={setFontScale} value={fontScale} />
          <time className="utility-bar__clock">{utilityClock}</time>
          <button
            className="user-chip"
            onClick={() => setLoginStep("entry")}
            type="button"
          >
            陈医生
          </button>
        </header>

        <main
          className={
            activeVisit && activeNavigation === "今日接诊"
              ? "main-content main-content--workspace"
              : "main-content"
          }
        >
          {activeNavigation === "收费发药" ? (
            <BillingShellPage />
          ) : activeNavigation === "药品" ? (
            <DrugCatalogPage />
          ) : activeNavigation === "诊所设置" ? (
            <ClinicAdminPage
              fontScale={fontScale}
              onChangeFontScale={setFontScale}
              readiness={readiness}
            />
          ) : activeNavigation === "护士台" ? (
            <NurseDeskPage />
          ) : activeNavigation === "患者" ? (
            <PatientDirectoryPage
              available={readiness === "ready"}
              onOpenQuickVisit={openQuickVisit}
            />
          ) : activeVisit ? (
            <DoctorWorkspacePanel
              encounter={activeVisit.encounter}
              key={activeVisit.encounter.id}
            />
          ) : (
            showHome()
          )}
        </main>
      </div>

      {quickVisitOpen && (
        <QuickVisit
          available={readiness === "ready"}
          onClose={() => setQuickVisitOpen(false)}
          onStarted={(patient, encounter) => {
            setActiveVisit({ patient, encounter });
            setActiveNavigation("今日接诊");
          }}
        />
      )}
    </div>
  );
}
