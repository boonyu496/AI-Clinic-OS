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
  children: ReactNode;
}) {
  const items = navigationFor(role, perspective);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#workspace-main">
        跳到主内容
      </a>
      <aside className="side-nav">
        <div className="brand-mark" aria-label="AI Clinic OS">
          <span className="brand-symbol">AI</span>
          <span>
            <strong>Clinic OS</strong>
            <small>小诊所工作台</small>
          </span>
        </div>
        <nav aria-label="主导航">
          {items.map((item) => {
            const Icon = iconForNavItem(item);
            return (
              <button
                className={
                  activeNav === item ? "nav-item nav-item--active" : "nav-item"
                }
                key={item}
                onClick={() => onNavigate(item)}
                type="button"
              >
                <span aria-hidden="true" className="nav-icon-wrap">
                  <Icon />
                </span>
                {item}
              </button>
            );
          })}
        </nav>
        <div className="foundation-label">
          <span>
            {role === "DOCTOR"
              ? "医生端 · SOLO 模式"
              : `${workspaceRoleLabel(role)}工作台 · 外壳`}
          </span>
          {role === "DOCTOR" ? <small>小诊所日常接诊</small> : null}
        </div>
      </aside>

      <div className="workspace-pane">
        <header className="utility-bar">
          <FoundationStatus className="utility-status" state={readiness} />
          <FontScaleControl
            persistToServer={Boolean(onLogout)}
            variant="compact"
          />
          <ClinicClock />
          <button
            aria-label={onLogout ? "退出登录" : "当前用户"}
            className="user-chip"
            disabled={!onLogout || signingOut}
            onClick={onLogout}
            type="button"
          >
            {signingOut
              ? "正在安全退出…"
              : `${operatorLabel ?? workspaceUserChip(role)}⌄`}
          </button>
        </header>
        {identitySource === "LOCAL_WALKTHROUGH" && (
          <p className="local-walkthrough-banner local-walkthrough-banner--chrome" role="status">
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
