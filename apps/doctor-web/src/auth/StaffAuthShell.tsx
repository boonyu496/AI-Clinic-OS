import { useEffect, useRef, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import { App } from "../App";
import { FontScaleControl } from "../display/FontScaleControl";
import {
  ClinicApiError,
  createStaffSession,
  revokeCurrentStaffSession,
  setClinicApiAccessToken,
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
  | "signed_out"
  | "redirecting"
  | "exchanging"
  | "mfa_required"
  | "authenticated"
  | "signing_out"
  | "error";

export interface StaffAuthShellProps {
  config?: StaffOidcConfig | null;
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

export function StaffAuthShell({ config }: StaffAuthShellProps) {
  const [oidcConfig] = useState<StaffOidcConfig | undefined>(() =>
    config === undefined ? readStaffOidcConfig() : (config ?? undefined),
  );
  const [state, setState] = useState<AuthState>(() => {
    if (!oidcConfig) return "unconfigured";
    return isCallbackLocation() ? "exchanging" : "signed_out";
  });
  const [message, setMessage] = useState<string>();
  const [mfaCode, setMfaCode] = useState("");
  const callbackStarted = useRef(false);

  async function establishServerSession(
    token: StaffAccessToken,
    challengeCode?: string,
  ): Promise<void> {
    setClinicApiAccessToken(token.accessToken, token.expiresAt);
    try {
      await createStaffSession(challengeCode);
      setMessage(undefined);
      setState("authenticated");
      if (isCallbackLocation()) {
        window.history.replaceState({}, document.title, "/");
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

  async function startLogin() {
    if (!oidcConfig) return;
    setMessage(undefined);
    setState("redirecting");
    try {
      const authorizationUrl = await createAuthorizationUrl(oidcConfig);
      window.location.assign(authorizationUrl);
    } catch (error) {
      setMessage(authErrorMessage(error));
      setState("error");
    }
  }

  async function completeMfa(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(undefined);
    try {
      await createStaffSession(mfaCode);
      setMfaCode("");
      setState("authenticated");
      window.history.replaceState({}, document.title, "/");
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
    } catch (error) {
      setMessage(authErrorMessage(error));
      setState("authenticated");
    }
  }

  if (state === "authenticated" || state === "signing_out") {
    return (
      <>
        {message && (
          <div className="auth-session-error" role="alert">
            {message}
          </div>
        )}
        <App
          onLogout={() => void logout()}
          signingOut={state === "signing_out"}
        />
      </>
    );
  }

  return (
    <main className="auth-page">
      <a className="skip-link" href="#staff-login-panel">
        跳到登录内容
      </a>
      <FontScaleControl />
      <Card className="auth-card" title="员工安全登录" id="staff-login-panel">
        <div className="auth-brand" aria-label="AI Clinic OS">
          <span className="brand-symbol">AI</span>
          <div>
            <strong>Clinic OS</strong>
            <span>Doctor Web</span>
          </div>
        </div>

        {state === "unconfigured" ? (
          <section aria-labelledby="login-unavailable-title">
            <StatusBadge tone="warning">登录未配置</StatusBadge>
            <h1 id="login-unavailable-title">员工登录暂不可用</h1>
            <p>
              当前浏览器没有完整的 OIDC Authorization Code + PKCE
              配置。系统不会使用模拟身份进入诊疗工作台。
            </p>
            <p className="auth-hint">
              请联系管理员完成身份提供方与回调地址配置。
            </p>
          </section>
        ) : state === "mfa_required" ? (
          <form
            className="auth-form"
            onSubmit={(event) => void completeMfa(event)}
          >
            <StatusBadge tone="warning">需要二次验证</StatusBadge>
            <h1>输入动态验证码</h1>
            <p>{message ?? "请输入认证器中当前显示的 6 位 TOTP 验证码。"}</p>
            <label>
              6 位验证码
              <input
                autoComplete="one-time-code"
                inputMode="numeric"
                maxLength={6}
                onChange={(event) =>
                  setMfaCode(event.target.value.replace(/\D/gu, ""))
                }
                pattern="[0-9]{6}"
                required
                value={mfaCode}
              />
            </label>
            <Button
              disabled={mfaCode.length !== 6}
              type="submit"
              variant="primary"
            >
              验证并进入工作台
            </Button>
          </form>
        ) : state === "exchanging" || state === "redirecting" ? (
          <section aria-live="polite">
            <StatusBadge tone="neutral">正在验证</StatusBadge>
            <h1>正在建立员工会话</h1>
            <p>正在校验登录回调并建立受审计的服务器会话，请稍候。</p>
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
            <h1 id="staff-login-title">登录 Doctor Web</h1>
            <p>
              使用诊所员工统一身份登录。角色、诊所范围和执业资格仅由服务器可信身份域确定。
            </p>
            <Button onClick={() => void startLogin()} variant="primary">
              使用员工账号登录
            </Button>
          </section>
        )}
      </Card>
    </main>
  );
}
