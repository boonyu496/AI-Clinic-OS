import { useEffect, useRef, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  applyAiDraftToNoteDraft,
  ClinicApiError,
  generateAiDraft,
  getPendingAiDraft,
  getBillableServiceItems,
  getClinicProfile,
  getDoctorWorkspace,
  getDisplayPreferences,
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
  updateDisplayPreferences,
  verifyDoctorWorkspaceAccess,
  type AiDraft,
  type AiDraftCandidate,
  type ClinicProfileReadResult,
  type DoctorWorkspace,
  type DisplayFontSize,
  type DisplayPreferences,
  type DrugCatalogItem,
  type InventoryStatusSnapshot,
  type EncounterSummary,
  type PatientCandidate,
  type PatientRegistrationInput,
  type StaffRosterView,
  type WorkspaceCapabilityScopeReadResult,
} from "./api/clinic-api";

type ClinicalReadiness = "checking" | "ready" | "unconfigured" | "unavailable";
type StaffAccessState =
  | "checking"
  | "authenticated"
  | "sign-in-required"
  | "forbidden"
  | "unavailable";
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
  "药品",
  "收支",
  "诊所管理",
  "知识库",
] as const;

const metrics = [
  { label: "今日患者", value: "0 人" },
  { label: "经营收费", value: "来源未配置" },
  { label: "经营数据", value: "暂不显示金额" },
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

function useStaffAccess(): {
  state: StaffAccessState;
  retry: () => void;
} {
  const [state, setState] = useState<StaffAccessState>("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState("checking");
    void verifyDoctorWorkspaceAccess()
      .then(() => {
        if (active) setState("authenticated");
      })
      .catch((requestError) => {
        if (!active) return;
        if (
          requestError instanceof ClinicApiError &&
          requestError.code === "AUTHENTICATION_REQUIRED"
        ) {
          setState("sign-in-required");
        } else if (
          requestError instanceof ClinicApiError &&
          requestError.code === "INTERNAL_WORKSPACE_ACCESS_FORBIDDEN"
        ) {
          setState("forbidden");
        } else {
          setState("unavailable");
        }
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  return { state, retry: () => setAttempt((current) => current + 1) };
}

export function safeSignInPath(value: string | undefined): string | undefined {
  if (!value?.startsWith("/") || value.startsWith("//")) return undefined;
  const parsed = new URL(value, window.location.origin);
  return parsed.origin === window.location.origin
    ? `${parsed.pathname}${parsed.search}${parsed.hash}`
    : undefined;
}

function StaffAccessPage({
  state,
  onRetry,
}: {
  state: Exclude<StaffAccessState, "authenticated">;
  onRetry: () => void;
}) {
  const signInPath = safeSignInPath(import.meta.env.VITE_STAFF_SIGN_IN_URL);
  return (
    <main className="staff-access-page">
      <section
        aria-labelledby="staff-access-title"
        className="staff-access-card"
      >
        <div
          aria-label="AI Clinic OS"
          className="brand-mark staff-access-brand"
        >
          <span className="brand-symbol">AI</span>
          <span>
            <strong>Clinic OS</strong>
            <small>诊所员工工作台</small>
          </span>
        </div>
        <p className="eyebrow">Protected staff access</p>
        <h1 id="staff-access-title">员工登录</h1>
        {state === "checking" && (
          <p aria-live="polite" role="status">
            正在验证当前员工会话…
          </p>
        )}
        {state === "sign-in-required" && (
          <div className="staff-access-message" role="status">
            <strong>需要诊所员工身份认证</strong>
            <p>
              系统不会在本页收集密码或访问令牌，认证由诊所配置的身份服务完成。
            </p>
            {signInPath ? (
              <a className="staff-access-link" href={signInPath}>
                使用诊所账号登录
              </a>
            ) : (
              <span className="staff-access-unconfigured">
                登录入口尚未配置
              </span>
            )}
          </div>
        )}
        {state === "forbidden" && (
          <div className="staff-access-message" role="alert">
            <strong>当前账号无权进入医生工作台</strong>
            <p>请联系诊所管理员核对有效成员关系、医生岗位与医师资格。</p>
          </div>
        )}
        {state === "unavailable" && (
          <div className="staff-access-message" role="alert">
            <strong>员工身份服务暂不可用</strong>
            <p>
              为保护诊所数据，工作台保持关闭。不会回退到本地身份或自报角色。
            </p>
            <Button onClick={onRetry}>重新验证</Button>
          </div>
        )}
      </section>
    </main>
  );
}

function useDisplayPreferences(): {
  preferences: DisplayPreferences;
  state: "loading" | "ready" | "saving" | "error";
  update: (fontSize: DisplayFontSize) => Promise<void>;
} {
  const [preferences, setPreferences] = useState<DisplayPreferences>({
    fontSize: "STANDARD",
    bodyFontSizePx: 14,
    version: 0,
    source: "DEFAULT",
  });
  const [state, setState] = useState<"loading" | "ready" | "saving" | "error">(
    "loading",
  );
  const idempotencyKeys = useRef(new Map<string, string>());

  useEffect(() => {
    let active = true;
    void getDisplayPreferences()
      .then((result) => {
        if (!active) return;
        setPreferences(result);
        setState("ready");
      })
      .catch(() => {
        if (active) setState("error");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.clinicFontSize = preferences.fontSize;
  }, [preferences.fontSize]);

  async function update(fontSize: DisplayFontSize) {
    if (fontSize === preferences.fontSize) return;
    setState("saving");
    try {
      const result = await updateDisplayPreferences(
        fontSize,
        preferences.version,
        getStableKey(
          idempotencyKeys.current,
          "display-preference",
          `${preferences.version}:${fontSize}`,
        ),
      );
      setPreferences(result);
      setState("ready");
    } catch {
      setState("error");
    }
  }

  return { preferences, state, update };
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

  return (
    <section aria-label="经营收费" className="billing-shell-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">经营信息参考</p>
          <h2>经营收费</h2>
          <p>服务项目、收费记录和日报由独立经营来源提供。</p>
        </div>
        <StatusBadge tone="neutral">Billing Contract Shell</StatusBadge>
      </header>

      <Card title="经营收费来源状态">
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
              <p>不会显示估算收费或经营金额；请继续使用独立的临床流程。</p>
            </>
          )}
        </div>
      </Card>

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

  return (
    <section aria-labelledby="drug-catalog-title" className="drug-catalog-page">
      <header className="drug-catalog-page__header">
        <div>
          <p className="eyebrow">Drug Catalog</p>
          <h2 id="drug-catalog-title">药品目录</h2>
          <p>
            查询诊所药品目录并核对规格、剂型、状态、来源与更新时间。药品信息不构成处方、发药或临床建议。
          </p>
        </div>
        <StatusBadge tone="neutral">仅查看</StatusBadge>
      </header>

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
        <Button disabled={state === "loading"} type="submit" variant="primary">
          {state === "loading" ? "正在查询…" : "搜索药品"}
        </Button>
      </form>

      {error && (
        <section className="drug-catalog-error" role="alert">
          <strong>药品目录暂不可用</strong>
          <span>{error}</span>
        </section>
      )}

      <section className="drug-catalog-layout">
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
              <p>详情仅展示目录信息，不包含库存、处方、发药或临床推荐。</p>
            </div>
          )}
          {detailState === "idle" && selectedDrug && (
            <section
              aria-label={`${selectedDrug.name}详情`}
              className="drug-catalog-detail"
            >
              <div className="drug-catalog-detail__title">
                <div>
                  <h3>{selectedDrug.name}</h3>
                  <p>{selectedDrug.genericName ?? "通用名未记录"}</p>
                </div>
                <StatusBadge tone={drugStatusTone(selectedDrug.status)}>
                  状态：{drugStatusLabel(selectedDrug.status)}
                </StatusBadge>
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
                          {inventoryStatus.source?.label ?? "未接入库存来源"}
                        </dd>
                      </div>
                      <div>
                        <dt>源数据更新时间</dt>
                        <dd>
                          {inventoryStatus.sourceUpdatedAt
                            ? formatDateTime(inventoryStatus.sourceUpdatedAt)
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
            </section>
          )}
        </Card>
      </section>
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

function ClinicAdminPage() {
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
          {profileState === "ready" && profile?.state === "not-configured" && (
            <div className="empty-state empty-state--compact">
              <span aria-hidden="true" className="empty-icon">
                ·
              </span>
              <strong>诊所资料尚未配置</strong>
              <p>当前只显示配置状态；资料维护将在后续独立切片中受控提供。</p>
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
              <p>名单只聚合已有成员、岗位与资格投影，不在此创建人员数据。</p>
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
                  capabilityScope.state === "configured" ? "success" : "warning"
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
                此范围只决定 UI 模块是否显示；不会授予权限、改变临床资格，或影响
                AI 安全、审计和人工确认。
              </p>
            </>
          )}
        </Card>
      </section>

      <p className="clinic-admin-page__notice">
        此页面不提供人员创建、邀请、角色管理、资格修改、诊所资料写入或能力范围写入。
      </p>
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
        <div>
          <p className="eyebrow">AI Assistant · synthetic validation only</p>
          <h2 id="ai-assistant-title">AI 病历整理候选</h2>
        </div>
        <StatusBadge tone="warning">仅候选 · 不会自动写入病历</StatusBadge>
      </div>
      <p className="ai-assistant__guidance">
        仅可提交合成测试数据。AI
        只整理已提供的事实，不提供诊断、处方、治疗或剂量建议。请审核后再显式应用到手工病历草稿。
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
      <AiAssistant encounter={encounter} onApply={applyAiCandidate} />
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
  const dialogRef = useRef<HTMLElement>(null);
  const initialFocusRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    queueMicrotask(() => {
      const initial =
        initialFocusRef.current ??
        dialogRef.current?.querySelector<HTMLElement>(
          "button:not([disabled]), input:not([disabled]), select:not([disabled])",
        );
      initial?.focus();
    });
  }, []);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  function handleDialogKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  async function findPatients(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() && !phone.trim() && !patientNumber.trim()) {
      setError("请至少输入姓名、手机号或患者号。");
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
      setError("创建新患者时姓名为必填项。");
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
      onKeyDown={handleDialogKeyDown}
      role="dialog"
    >
      <section className="quick-visit-dialog" ref={dialogRef}>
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
                  ref={initialFocusRef}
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
              <div
                className="form-error"
                ref={errorRef}
                role="alert"
                tabIndex={-1}
              >
                {error}
              </div>
            )}

            {searched && (
              <section aria-label="患者搜索结果" className="candidate-results">
                <div className="candidate-results__heading">
                  <strong aria-live="polite" role="status">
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

function AuthenticatedApp() {
  const readiness = useClinicalReadiness();
  const displayPreferences = useDisplayPreferences();
  const [quickVisitOpen, setQuickVisitOpen] = useState(false);
  const quickVisitTrigger = useRef<HTMLButtonElement>(null);
  const [activeNavigation, setActiveNavigation] =
    useState<(typeof navigation)[number]>("首页");
  const [activeVisit, setActiveVisit] = useState<{
    patient: PatientCandidate;
    encounter: EncounterSummary;
  }>();

  function closeQuickVisit() {
    setQuickVisitOpen(false);
    queueMicrotask(() => quickVisitTrigger.current?.focus());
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
                activeNavigation === item
                  ? "nav-item nav-item--active"
                  : "nav-item"
              }
              key={item}
              onClick={() => setActiveNavigation(item)}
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
            <label className="display-preference-control">
              字体大小
              <select
                aria-label="字体大小"
                aria-describedby="display-preference-status"
                disabled={displayPreferences.state === "saving"}
                onChange={(event) =>
                  void displayPreferences.update(
                    event.target.value as DisplayFontSize,
                  )
                }
                value={displayPreferences.preferences.fontSize}
              >
                <option value="STANDARD">标准 14px</option>
                <option value="LARGE">大 16px</option>
                <option value="EXTRA_LARGE">特大 18px</option>
              </select>
              <span className="visually-hidden" id="display-preference-status">
                {displayPreferences.state === "error"
                  ? "显示偏好暂无法同步，当前保留现有显示。"
                  : displayPreferences.state === "saving"
                    ? "正在保存显示偏好。"
                    : "显示偏好已同步。"}
              </span>
            </label>
            <FoundationStatus state={readiness} />
            <span className="user-chip">陈医生</span>
          </div>
        </header>

        {activeNavigation === "首页" && (
          <>
            <section className="primary-actions" aria-label="高频操作">
              <button
                className="clinic-button clinic-button--primary"
                onClick={() => setQuickVisitOpen(true)}
                ref={quickVisitTrigger}
                type="button"
              >
                ＋ 直接接诊
              </button>
              <Button disabled>搜索患者</Button>
              <Button disabled>经营功能规划中</Button>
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
          </>
        )}

        {activeNavigation === "收支" ? (
          <BillingShellPage />
        ) : activeNavigation === "药品" ? (
          <DrugCatalogPage />
        ) : activeNavigation === "诊所管理" ? (
          <ClinicAdminPage />
        ) : !activeVisit ? (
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
          onClose={closeQuickVisit}
          onStarted={(patient, encounter) =>
            setActiveVisit({ patient, encounter })
          }
        />
      )}
    </div>
  );
}

export function App() {
  const staffAccess = useStaffAccess();
  if (staffAccess.state !== "authenticated") {
    return (
      <StaffAccessPage state={staffAccess.state} onRetry={staffAccess.retry} />
    );
  }
  return <AuthenticatedApp />;
}
