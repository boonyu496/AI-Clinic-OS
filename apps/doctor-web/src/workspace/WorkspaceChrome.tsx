import type { ReactNode } from "react";
import { FontScaleControl } from "../display/FontScaleControl";
import { FoundationStatus } from "./clinical-readiness";
import type { ClinicalReadiness } from "./ui-helpers";
import {
  navigationFor,
  soloPerspectives,
  workspaceGreeting,
  workspaceRoleLabel,
  workspaceUserChip,
  type ClinicWorkspaceRole,
  type IdentitySource,
  type SoloPerspective,
  type WorkspaceNavItem,
} from "./workspace-model";

export function WorkspaceChrome({
  role,
  identitySource,
  readiness,
  activeNav,
  onNavigate,
  perspective,
  onPerspective,
  onLogout,
  signingOut,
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
  children: ReactNode;
}) {
  const items = navigationFor(role, perspective);
  const showSoloSwitcher = role === "DOCTOR";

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
          {items.map((item) => (
            <button
              className={
                activeNav === item ? "nav-item nav-item--active" : "nav-item"
              }
              key={item}
              onClick={() => onNavigate(item)}
              type="button"
            >
              <span aria-hidden="true" className="nav-dot" />
              {item}
            </button>
          ))}
        </nav>
        <p className="foundation-label">
          {workspaceRoleLabel(role)}工作台 · 外壳
        </p>
      </aside>

      <main className="main-content" id="workspace-main">
        <header className="top-bar">
          <div>
            <p className="eyebrow">
              {role === "PLATFORM_ADMIN"
                ? "Platform Operations"
                : "Daily Command Center"}
            </p>
            <h1>{workspaceGreeting(role)}</h1>
          </div>
          <div className="top-bar__status" aria-live="polite">
            {showSoloSwitcher && (
              <div
                aria-label="工作台视角"
                className="perspective-switcher"
                role="group"
              >
                {soloPerspectives.map((item) => (
                  <button
                    aria-pressed={perspective === item.id}
                    className={
                      perspective === item.id
                        ? "perspective-switcher__item perspective-switcher__item--active"
                        : "perspective-switcher__item"
                    }
                    key={item.id}
                    onClick={() => onPerspective(item.id)}
                    type="button"
                  >
                    <span aria-hidden="true">{item.icon}</span>
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            <FontScaleControl persistToServer={Boolean(onLogout)} />
            <FoundationStatus state={readiness} />
            <button
              aria-label={onLogout ? "退出登录" : "当前用户"}
              className="user-chip"
              disabled={!onLogout || signingOut}
              onClick={onLogout}
              type="button"
            >
              {signingOut
                ? "正在安全退出…"
                : onLogout
                  ? `${workspaceUserChip(role)} · 退出`
                  : workspaceUserChip(role)}
            </button>
          </div>
        </header>

        {identitySource === "LOCAL_WALKTHROUGH" && (
          <p className="local-walkthrough-banner" role="status">
            本地演示视角（非服务器身份）。不会签发令牌、不会建立员工会话，也不能授予签方或发药权限。
          </p>
        )}

        {children}
      </main>
    </div>
  );
}
