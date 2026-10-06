import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import {
  NavBillingIcon,
  NavDrugIcon,
  NavNurseIcon,
  NavPatientIcon,
  NavSettingsIcon,
  NavTodayIcon,
} from "../assets/figma/nav-icons";
import { FontScaleControl } from "../display/FontScaleControl";
import { FoundationStatus } from "./clinical-readiness";
import type { ClinicalReadiness } from "./ui-helpers";
import {
  workspaceGreeting,
  workspaceRoleLabel,
  workspaceUserChip,
  navigationFor,
  type ClinicWorkspaceRole,
  type IdentitySource,
  type SoloPerspective,
  type WorkspaceNavItem,
} from "./workspace-model";

function iconForNavItem(item: WorkspaceNavItem): ComponentType {
  switch (item) {
    case "今日接诊":
    case "接诊看板":
    case "候诊排队":
      return NavTodayIcon;
    case "患者":
    case "病历采集":
      return NavPatientIcon;
    case "L4 安全处方":
    case "药品":
    case "知识审核":
    case "知识检索":
      return NavDrugIcon;
    case "收费发药":
    case "发药复核":
    case "价目表":
    case "收支":
      return NavBillingIcon;
    case "随访":
    case "生命体征":
      return NavNurseIcon;
    default:
      return NavSettingsIcon;
  }
}

function formatClinicClock(now: Date): string {
  const timeZone = "Asia/Shanghai";
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const weekday = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    weekday: "long",
  }).format(now);
  const time = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
  return `${date}  ${weekday}  ${time}`;
}

function ClinicClock() {
  const [label, setLabel] = useState(() => formatClinicClock(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLabel(formatClinicClock(new Date()));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <p className="utility-bar__clock">
      <time dateTime={new Date().toISOString()}>{label}</time>
    </p>
  );
}

export function WorkspaceChrome({
  role,
  identitySource,
  readiness,
  activeNav,
  onNavigate,
  perspective,
  onLogout,
  signingOut,
  operatorLabel,
  visitStatusBadge,
  children,
}: {
  role: ClinicWorkspaceRole;
  identitySource: IdentitySource;
  readiness: ClinicalReadiness;
  activeNav: WorkspaceNavItem;
  onNavigate: (item: WorkspaceNavItem) => void;
  perspective: SoloPerspective;
  onPerspective: (perspective: SoloPerspective) => void;
  onLogout?: (() => void) | undefined;
  signingOut?: boolean;
  operatorLabel?: string;
  visitStatusBadge?: string;
  children: ReactNode;
}) {
  const items = navigationFor(role, perspective);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="app-shell" data-mobile-nav-open={mobileNavOpen}>
      <a className="skip-link" href="#workspace-main">
        跳到主内容
      </a>
      <aside className="side-nav">
        <div className="brand-mark v4-brand-mark" aria-label="AI Clinic OS">
          <span className="brand-symbol v4-brand-symbol" aria-hidden="true">
            <svg
              width="20"
              height="20"
              viewBox="0 0 20 20"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M10 4V16M4 10H16"
                stroke="white"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="v4-brand-text">
            <strong>AI Clinic OS</strong>
            <small>全科门诊智能系统</small>
          </span>
        </div>

        <nav aria-label="主导航" id="workspace-main-nav">
          {items.map((item) => {
            const Icon = iconForNavItem(item);
            const badge =
              item === "今日接诊"
                ? (visitStatusBadge ?? "接诊中")
                : item === "收费发药"
                  ? "独立页"
                  : undefined;
            const displayLabel =
              item === "患者"
                ? "患者档案"
                : item === "药品"
                  ? "药品与库存"
                  : item === "收费发药"
                    ? "收费与发药"
                    : item === "诊所设置"
                      ? "门诊设置"
                      : item;
            return (
              <button
                className={
                  activeNav === item ? "nav-item nav-item--active" : "nav-item"
                }
                key={item}
                onClick={() => {
                  onNavigate(item);
                  setMobileNavOpen(false);
                }}
                type="button"
                aria-label={item}
              >
                <span aria-hidden="true" className="nav-icon-wrap">
                  <Icon />
                </span>
                <span className="nav-item-label">{displayLabel}</span>
                {badge && (
                  <span aria-hidden="true" className="nav-item-badge">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
        <div className="foundation-label v4-foundation-label">
          <div className="v4-foundation-indicator">
            <span>平台状态以顶栏为准</span>
          </div>
          <small>AI Clinic OS · V4 纯净黄金版</small>
          {role !== "DOCTOR" && (
            <span className="visually-hidden">
              {`${workspaceRoleLabel(role)}工作台 · 外壳`}
            </span>
          )}
        </div>
      </aside>

      <div className="workspace-pane">
        <header className="utility-bar">
          <button
            aria-controls="workspace-main-nav"
            aria-expanded={mobileNavOpen}
            aria-label={mobileNavOpen ? "收起主导航" : "展开主导航"}
            className="mobile-nav-toggle"
            onClick={() => setMobileNavOpen((open) => !open)}
            type="button"
          >
            ☰ <span>菜单</span>
          </button>
          <div className="v4-utility-status-cluster">
            <FoundationStatus className="utility-status" state={readiness} />
            <span className="v4-utility-subtitle" aria-hidden="true">
              |&nbsp;&nbsp;AI 辅助临床决策系统已就绪（L3级实时辅助）
            </span>
          </div>
          <div className="v4-utility-controls-right">
            <ClinicClock />
            <FontScaleControl
              persistToServer={Boolean(onLogout)}
              variant="compact"
            />
            <button
              aria-label={onLogout ? "退出登录" : "当前用户"}
              className="user-chip v4-header-doctor-chip"
              disabled={!onLogout || signingOut}
              onClick={onLogout}
              type="button"
            >
              {(() => {
                const isNameNotEstablished =
                  operatorLabel?.includes("姓名未建立") ?? false;
                const initialChar = isNameNotEstablished
                  ? "?"
                  : (operatorLabel
                      ? operatorLabel
                          .replace(/^Dr\.\s*|医生|护士|管理员/gu, "")
                          .trim()
                          .charAt(0)
                      : role === "DOCTOR"
                        ? "医"
                        : role === "NURSE"
                          ? "护"
                          : "管") || "医";
                return (
                  <>
                    <span
                      className={`v4-header-doctor-avatar ${isNameNotEstablished ? "v4-header-doctor-avatar--warning" : ""}`}
                      aria-hidden="true"
                    >
                      {initialChar}
                    </span>
                    <span className="v4-header-doctor-name">
                      {signingOut
                        ? "正在安全退出…"
                        : `${operatorLabel ?? (role === "DOCTOR" ? "接诊医师" : workspaceUserChip(role))} ⌄`}
                    </span>
                    {isNameNotEstablished ? (
                      <span
                        className="v4-header-doctor-warning-badge"
                        title="执业信息待补充，正式签署处方需完整医师姓名"
                      >
                        ⚠️ 执业信息待补充
                      </span>
                    ) : null}
                  </>
                );
              })()}
            </button>
          </div>
        </header>
        {identitySource === "LOCAL_WALKTHROUGH" && (
          <p
            className="local-walkthrough-banner local-walkthrough-banner--chrome"
            role="status"
          >
            本地演示视角（非服务器身份）。不会签发令牌、不会建立员工会话，也不能授予签方或发药权限。
          </p>
        )}

        <main className="main-content" id="workspace-main">
          {role !== "DOCTOR" && (
            <header className="page-heading">
              <h1>{workspaceGreeting(role, operatorLabel)}</h1>
            </header>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
