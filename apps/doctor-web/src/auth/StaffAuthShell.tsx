import { useEffect, useRef, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import { App } from "../App";
import { ClinicalScribeCapturePage } from "../ClinicalScribeCapturePage";
import { FontScaleControl } from "../display/FontScaleControl";
import { LocalRoleSwitcher } from "./LocalRoleSwitcher";
import { isLocalRoleSwitcherEnabled } from "../workspace/local-role-switcher";
import {
  isClinicWorkspaceRole,
  staffOperatorLabel,
  type ClinicWorkspaceRole,
} from "../workspace/workspace-model";
import {
  ClinicApiError,
  createStaffSession,
  getCurrentStaffSession,
  revokeCurrentStaffSession,
  setClinicApiAccessToken,
  type StaffSessionView,
} from "../api/clinic-api";
import {
  clearOidcTransaction,
  completeAuthorizationCallback,
  createAuthorizationUrl,
  OidcFlowError,
  readStaffOidcConfig,
  type StaffAccessToken,
  type StaffOidcConfig,
} from "./oidc-client";

type AuthState =
  | "unconfigured"
  | "restoring"
  | "signed_out"
  | "redirecting"
  | "exchanging"
  | "mfa_required"
  | "authenticated"
  | "signing_out"
  | "unavailable"
  | "error";

const AUTH_RETURN_PATH_KEY = "ai-clinic-auth-return-path";

function requestedPath(): "/" | "/scribe-capture" {
  return window.location.pathname === "/scribe-capture"
    ? "/scribe-capture"
    : "/";
}

function restoreRequestedPath(): void {
  const saved = window.sessionStorage.getItem(AUTH_RETURN_PATH_KEY);
  window.sessionStorage.removeItem(AUTH_RETURN_PATH_KEY);
  window.history.replaceState(
    {},
    document.title,
    saved === "/scribe-capture" ? "/scribe-capture" : "/",
  );
}

export interface StaffAuthShellProps {
  config?: StaffOidcConfig | null;
  allowLocalRoleSwitcher?: boolean;
}

function authErrorMessage(error: unknown): string {
  if (error instanceof ClinicApiError || error instanceof OidcFlowError) {
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return "员工登录未完成，请重新尝试。";
}

function isCallbackLocation(): boolean {
  return window.location.pathname === "/auth/callback";
}

export function StaffAuthShell({
  config,
  allowLocalRoleSwitcher,
}: StaffAuthShellProps) {
  const [oidcConfig] = useState<StaffOidcConfig | undefined>(() =>
    config === undefined ? readStaffOidcConfig() : (config ?? undefined),
  );
  const [state, setState] = useState<AuthState>(() => {
    if (!oidcConfig) return "unconfigured";
    if (isCallbackLocation()) return "exchanging";
    return "restoring";
  });
  const [message, setMessage] = useState<string>();
  const [mfaCode, setMfaCode] = useState("");
  const [mfaSecondsRemaining, setMfaSecondsRemaining] = useState(30);
  const mfaInputs = useRef<Array<HTMLInputElement | null>>([]);
  const [walkthroughRole, setWalkthroughRole] = useState<ClinicWorkspaceRole>();
  const [sessionRole, setSessionRole] = useState<ClinicWorkspaceRole>();
  const [operatorLabel, setOperatorLabel] = useState<string>();
  const [sessionClinicId, setSessionClinicId] = useState<string>();
  const callbackStarted = useRef(false);
  const restoreStarted = useRef(false);
  const localSwitcherEnabled =
    allowLocalRoleSwitcher ?? isLocalRoleSwitcherEnabled();

  function enterResolvedWorkspace(
    workspaceRole: ClinicWorkspaceRole | null,
  ): boolean {
    if (!isClinicWorkspaceRole(workspaceRole)) {
      setSessionRole(undefined);
      setMessage(
        "当前身份没有可进入的工作台角色。系统不会默认进入医生工作台。",
      );
      setState("error");
      return false;
    }
    setSessionRole(workspaceRole);
    setMessage(undefined);
    setState("authenticated");
    return true;
  }

  function applyStaffSession(session: StaffSessionView): boolean {
    if (!enterResolvedWorkspace(session.workspaceRole)) {
      return false;
    }
    if (isClinicWorkspaceRole(session.workspaceRole)) {
      setOperatorLabel(
        staffOperatorLabel({
          workspaceRole: session.workspaceRole,
          ...(session.operatorDisplayName
            ? { displayName: session.operatorDisplayName }
            : {}),
        }),
      );
      setSessionClinicId(session.clinicId);
    }
    return true;
  }

  async function establishServerSession(
    token: StaffAccessToken,
    challengeCode?: string,
  ): Promise<void> {
    setClinicApiAccessToken(token.accessToken, token.expiresAt);
    try {
      const session = await createStaffSession(challengeCode);
      if (!applyStaffSession(session)) {
        return;
      }
      if (isCallbackLocation()) {
        restoreRequestedPath();
      }
    } catch (error) {
      if (
        error instanceof ClinicApiError &&
        error.code === "MFA_CHALLENGE_REQUIRED"
      ) {
        setMessage(error.message);
        setState("mfa_required");
        return;
      }
      setClinicApiAccessToken(undefined);
      setMessage(authErrorMessage(error));
      setState("error");
    }
  }

  useEffect(() => {
    if (state !== "mfa_required") return;
    const update = () =>
      setMfaSecondsRemaining(30 - (Math.floor(Date.now() / 1000) % 30));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [state]);

  useEffect(() => {
    if (!oidcConfig || !isCallbackLocation() || callbackStarted.current) {
      return;
    }
    callbackStarted.current = true;
    void completeAuthorizationCallback(window.location.href, oidcConfig)
      .then(async (token) => {
        await establishServerSession(token);
      })
      .catch((error: unknown) => {
        setClinicApiAccessToken(undefined);
        setMessage(authErrorMessage(error));
        setState("error");
      });
  }, [oidcConfig]);

  useEffect(() => {
    if (
      !oidcConfig ||
      isCallbackLocation() ||
      restoreStarted.current ||
      state !== "restoring"
    ) {
      return;
    }
    restoreStarted.current = true;
    void getCurrentStaffSession()
      .then((session) => {
        applyStaffSession(session);
      })
      .catch((error: unknown) => {
        if (
          error instanceof ClinicApiError &&
          [
            "AUTHENTICATION_REQUIRED",
            "SESSION_NOT_FOUND",
            "SESSION_EXPIRED",
            "SESSION_REVOKED",
            "SESSION_SCOPE_MISMATCH",
            "MFA_REQUIRED",
            "MFA_SESSION_CHALLENGE_REQUIRED",
          ].includes(error.code)
        ) {
          setMessage(
            error.code === "SESSION_EXPIRED" || error.code === "SESSION_REVOKED"
              ? error.message
              : undefined,
          );
          setState("signed_out");
          return;
        }
        setMessage(authErrorMessage(error));
        setState("unavailable");
      });
  }, [oidcConfig, state]);

  async function startLogin() {
    if (!oidcConfig) return;
    setMessage(undefined);
    setState("redirecting");
    try {
      window.sessionStorage.setItem(AUTH_RETURN_PATH_KEY, requestedPath());
      const authorizationUrl = await createAuthorizationUrl(oidcConfig);
      window.location.assign(authorizationUrl);
    } catch (error) {
      setMessage(authErrorMessage(error));
      setState("error");
    }
  }

  async function completeMfa(codeToSubmit = mfaCode) {
    if (!/^\d{6}$/.test(codeToSubmit)) return;
    setMessage(undefined);
    try {
      const session = await createStaffSession(codeToSubmit);
      if (!applyStaffSession(session)) {
        return;
      }
      setMfaCode("");
      restoreRequestedPath();
    } catch (error) {
      const retryableMfaFailure =
        error instanceof ClinicApiError &&
        ["MFA_CHALLENGE_REQUIRED", "MFA_CODE_INVALID"].includes(error.code);
      if (!retryableMfaFailure) {
        setClinicApiAccessToken(undefined);
      }
      setMessage(authErrorMessage(error));
      setState(retryableMfaFailure ? "mfa_required" : "error");
    }
  }

  async function logout() {
    if (!oidcConfig) return;
    setMessage(undefined);
    setState("signing_out");
    try {
      await revokeCurrentStaffSession();
      setClinicApiAccessToken(undefined);
      clearOidcTransaction();
      if (oidcConfig.endSessionEndpoint) {
        const logoutUrl = new URL(oidcConfig.endSessionEndpoint);
        logoutUrl.searchParams.set(
          "post_logout_redirect_uri",
          window.location.origin,
        );
        window.location.assign(logoutUrl.toString());
        return;
      }
      setState("signed_out");
      setSessionRole(undefined);
    } catch (error) {
      setMessage(authErrorMessage(error));
      setState("authenticated");
    }
  }

  if (walkthroughRole) {
    if (requestedPath() === "/scribe-capture" && walkthroughRole === "DOCTOR") {
      return (
        <ClinicalScribeCapturePage
          onLogout={() => setWalkthroughRole(undefined)}
        />
      );
    }
    return (
      <App
        identitySource="LOCAL_WALKTHROUGH"
        onLogout={() => setWalkthroughRole(undefined)}
        workspaceRole={walkthroughRole}
      />
    );
  }

  if ((state === "authenticated" || state === "signing_out") && sessionRole) {
    if (requestedPath() === "/scribe-capture") {
      if (sessionRole !== "DOCTOR") {
        return (
          <main className="login-shell auth-page">
            <Card className="auth-card login-card login-card--form">
              <StatusBadge tone="danger">无采音权限</StatusBadge>
              <h1>仅医生可启用问诊采音设备</h1>
              <p>当前服务器身份不具备医生角色，系统未启用麦克风。</p>
              <Button onClick={() => void logout()} variant="secondary">
                退出登录
              </Button>
            </Card>
          </main>
        );
      }
      return <ClinicalScribeCapturePage onLogout={() => void logout()} />;
    }
    return (
      <>
        {message && (
          <div className="auth-session-error" role="alert">
            {message}
          </div>
        )}
        <App
          identitySource="OIDC_SESSION"
          onLogout={() => void logout()}
          {...(operatorLabel ? { operatorLabel } : {})}
          {...(sessionClinicId ? { sessionClinicId } : {})}
          signingOut={state === "signing_out"}
          workspaceRole={sessionRole}
        />
      </>
    );
  }

  return (
    <main className="login-shell auth-page">
      <a className="skip-link" href="#staff-login-panel">
        跳到登录内容
      </a>
      <header className="login-bar">
        <div className="login-bar__brand" aria-label="AI Clinic OS">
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
          <span>
            <strong>AI Clinic OS</strong>
            <small>全科门诊智能系统 · 员工安全登录</small>
          </span>
        </div>
        <div className="login-bar__actions">
          <FontScaleControl
            enableShortcuts={true}
            persistToServer={false}
            variant="compact"
          />
        </div>
      </header>
      <div className="login-main">
        <Card
          className="auth-card login-card login-card--form"
          id="staff-login-panel"
        >
          <div className="auth-brand" aria-label="AI Clinic OS">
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
            <div>
              <strong>AI Clinic OS</strong>
              <span>诊所员工工作台</span>
            </div>
          </div>

          {state === "unconfigured" ? (
            <section aria-labelledby="login-unavailable-title">
              <StatusBadge tone="warning">登录未配置</StatusBadge>
              <h1 id="login-unavailable-title">员工登录暂不可用</h1>
              <p>
                当前浏览器没有完整的 OIDC Authorization Code + PKCE
                配置。系统不会使用模拟员工身份或访问令牌进入诊疗工作台。
              </p>
              <p className="auth-hint">
                请联系管理员完成身份提供方与回调地址配置。
              </p>
              {localSwitcherEnabled && (
                <LocalRoleSwitcher onSelect={setWalkthroughRole} />
              )}
            </section>
          ) : state === "mfa_required" ? (
            <div className="auth-form" role="region" aria-label="双因子验证">
              <StatusBadge tone="warning">需要二次验证</StatusBadge>
              <h1>输入动态验证码</h1>
              <p>
                {message ?? "请输入认证器中当前显示的 6 位 TOTP 动态验证码。"}
              </p>

              <div className="mfa-pin-wrapper">
                <div className="mfa-pin-label">
                  <span className="mfa-pin-title">6 位验证码</span>
                  <div
                    className="mfa-pin-slots"
                    role="group"
                    aria-label="安全字符六位数字"
                  >
                    {[0, 1, 2, 3, 4, 5].map((index) => (
                      <input
                        key={index}
                        ref={(element) => {
                          mfaInputs.current[index] = element;
                        }}
                        id={`auth-cell-${index}`}
                        name={`auth_cell_${index}`}
                        aria-autocomplete="none"
                        aria-label={
                          index === 0 ? "6 位验证码" : `第 ${index + 1} 位`
                        }
                        autoCapitalize="off"
                        autoComplete="off"
                        autoCorrect="off"
                        className="mfa-pin-slot"
                        data-1p-ignore="true"
                        data-bwignore="true"
                        data-form-type="other"
                        data-lpignore="true"
                        inputMode="numeric"
                        maxLength={index === 0 ? 6 : 1}
                        onChange={(event) => {
                          const digits = event.target.value.replace(/\D/gu, "");
                          const slots = mfaCode.padEnd(6, " ").split("");
                          for (
                            let offset = 0;
                            offset < digits.length && index + offset < 6;
                            offset += 1
                          ) {
                            slots[index + offset] = digits[offset] ?? " ";
                          }
                          if (!digits) slots[index] = " ";
                          const nextCode = slots.join("").trimEnd();
                          setMfaCode(nextCode);
                          if (digits) {
                            const nextIndex = Math.min(
                              index + digits.length,
                              5,
                            );
                            mfaInputs.current[nextIndex]?.focus();
                          }
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            if (/^\d{6}$/.test(mfaCode)) {
                              void completeMfa(mfaCode);
                            }
                          } else if (
                            event.key === "Backspace" &&
                            !mfaCode[index] &&
                            index > 0
                          ) {
                            mfaInputs.current[index - 1]?.focus();
                          } else if (event.key === "ArrowLeft" && index > 0) {
                            mfaInputs.current[index - 1]?.focus();
                          } else if (event.key === "ArrowRight" && index < 5) {
                            mfaInputs.current[index + 1]?.focus();
                          }
                        }}
                        onPaste={(event) => {
                          const digits = event.clipboardData
                            .getData("text")
                            .replace(/\D/gu, "")
                            .slice(0, 6);
                          if (!digits) return;
                          event.preventDefault();
                          setMfaCode(digits);
                          mfaInputs.current[
                            Math.min(digits.length, 5)
                          ]?.focus();
                        }}
                        placeholder=" "
                        spellCheck={false}
                        value={mfaCode[index] ?? ""}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="mfa-timer-row">
                <span className="mfa-timer-badge">
                  <span className="mfa-timer-pulse" aria-hidden="true" />
                  动态令牌周期参考：剩余 {mfaSecondsRemaining} 秒
                </span>
              </div>

              <Button
                disabled={!/^\d{6}$/.test(mfaCode)}
                type="button"
                variant="primary"
                onClick={() => void completeMfa(mfaCode)}
              >
                验证并进入工作台
              </Button>
              <div className="auth-form-links">
                <button
                  type="button"
                  className="auth-link-button"
                  onClick={() => {
                    setMfaCode("");
                    void startLogin();
                  }}
                >
                  返回重新登录
                </button>
              </div>
            </div>
          ) : state === "exchanging" || state === "redirecting" ? (
            <section aria-live="polite">
              <StatusBadge tone="neutral">正在验证</StatusBadge>
              <h1>正在建立员工会话</h1>
              <p>正在校验登录回调并建立受审计的服务器会话，请稍候。</p>
            </section>
          ) : state === "restoring" ? (
            <section aria-live="polite">
              <StatusBadge tone="neutral">正在恢复</StatusBadge>
              <h1>正在恢复员工会话</h1>
              <p>正在从服务器确认当前会话，请稍候。</p>
            </section>
          ) : state === "unavailable" ? (
            <section aria-labelledby="identity-unavailable-title">
              <StatusBadge tone="warning">身份服务不可用</StatusBadge>
              <h1 id="identity-unavailable-title">无法确认员工会话</h1>
              <p role="alert">
                {message ?? "身份服务暂时不可用。系统不会猜测登录状态。"}
              </p>
              <Button onClick={() => void startLogin()} variant="primary">
                重新登录
              </Button>
            </section>
          ) : state === "error" ? (
            <section aria-labelledby="login-error-title">
              <StatusBadge tone="danger">登录失败</StatusBadge>
              <h1 id="login-error-title">未进入诊疗工作台</h1>
              <p role="alert">{message}</p>
              <Button onClick={() => void startLogin()} variant="primary">
                重新登录
              </Button>
            </section>
          ) : (
            <section aria-labelledby="staff-login-title">
              <StatusBadge tone="neutral">仅限诊所员工</StatusBadge>
              <h1 id="staff-login-title">员工安全登录</h1>
              <p>
                使用诊所员工账号登录。角色、诊所范围和执业资格仅由服务器确定。
              </p>
              {message && <p role="alert">{message}</p>}
              <Button onClick={() => void startLogin()} variant="primary">
                使用员工账号登录
              </Button>
              {localSwitcherEnabled && (
                <LocalRoleSwitcher onSelect={setWalkthroughRole} />
              )}
            </section>
          )}
        </Card>
      </div>
    </main>
  );
}
