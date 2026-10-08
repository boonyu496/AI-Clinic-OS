import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaffAuthShell } from "./StaffAuthShell";
import { createAuthorizationUrl, type StaffOidcConfig } from "./oidc-client";

const config: StaffOidcConfig = {
  issuer: "https://idp.example.test",
  clientId: "doctor-web",
  authorizationEndpoint: "https://idp.example.test/authorize",
  tokenEndpoint: "https://idp.example.test/token",
  redirectUri: "http://localhost/auth/callback",
  scope: "openid profile email",
};

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

async function prepareCallback(): Promise<void> {
  const authorizationUrl = await createAuthorizationUrl(config);
  const state = new URL(authorizationUrl).searchParams.get("state");
  window.history.pushState(
    {},
    "",
    `/auth/callback?code=authorization-code&state=${state}`,
  );
}

function appBackgroundResponse(url: string): Response {
  if (url.includes("/v1/staff-identity/sessions/current")) {
    return jsonResponse(
      {
        error: {
          code: "AUTHENTICATION_REQUIRED",
          message: "需要有效身份认证。",
        },
      },
      false,
    );
  }
  if (url.includes("/health/ready")) {
    return jsonResponse(
      {
        status: "not_ready",
        checks: { clinicalPlatform: "unconfigured" },
      },
      false,
    );
  }
  return jsonResponse(
    { error: { code: "UNCONFIGURED", message: "未配置" } },
    false,
  );
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState({}, "", "/");
  vi.unstubAllGlobals();
});

describe("StaffAuthShell", () => {
  it("fails closed with an explicit unavailable screen when OIDC is not configured while providing font scale controls", () => {
    render(<StaffAuthShell allowLocalRoleSwitcher={false} config={null} />);

    expect(
      screen.getByRole("heading", { name: "员工登录暂不可用" }),
    ).toBeInTheDocument();
    expect(screen.getByText("字号")).toBeInTheDocument();
    expect(screen.queryByText("早上好，陈医生")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "以医生进入" }),
    ).not.toBeInTheDocument();
  });

  it("allows adjusting font scale on unauthenticated login screen and persists to localStorage", () => {
    render(<StaffAuthShell allowLocalRoleSwitcher={false} config={null} />);

    const extraLargeRadio = screen.getByRole("radio", {
      name: "特大号 22 像素",
    });
    fireEvent.click(extraLargeRadio);

    expect(document.documentElement.dataset.fontScale).toBe("extra-large");
    expect(
      document.documentElement.style.getPropertyValue("--font-scale"),
    ).toBe("1.375");
    expect(localStorage.getItem("ai-clinic.display.font-scale")).toBe(
      "extra-large",
    );
  });

  it("lets a local walkthrough skip OIDC without minting a session token", async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(appBackgroundResponse(url)),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<StaffAuthShell allowLocalRoleSwitcher config={null} />);
    fireEvent.click(screen.getByRole("button", { name: "以医生进入" }));

    expect(
      await screen.findByRole("heading", { name: "早上好，医生" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/本地演示视角（非服务器身份）/),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes("/v1/staff-identity/sessions"),
      ),
    ).toBe(false);
  });

  it("shows an IdP callback failure without entering the clinical workspace", async () => {
    window.history.pushState({}, "", "/auth/callback?error=access_denied");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<StaffAuthShell config={config} />);

    expect(
      await screen.findByRole("heading", { name: "未进入诊疗工作台" }),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("exchanges the callback, injects the in-memory bearer, and enters the workspace", async () => {
    await prepareCallback();
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === config.tokenEndpoint) {
        return Promise.resolve(
          jsonResponse({
            access_token: "synthetic-access-token",
            token_type: "Bearer",
            expires_in: 300,
          }),
        );
      }
      if (url.includes("/v1/staff-identity/sessions")) {
        expect(new Headers(init?.headers).get("Authorization")).toBe(
          "Bearer synthetic-access-token",
        );
        return Promise.resolve(
          jsonResponse({
            data: {
              sessionId: "session-1",
              expiresAt: "2026-09-08T13:00:00.000Z",
              workspaceRole: "DOCTOR",
            },
          }),
        );
      }
      return Promise.resolve(appBackgroundResponse(url));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<StaffAuthShell config={config} />);

    expect(
      await screen.findByRole("heading", { name: "早上好，医生" }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });

  it("keeps the bearer in memory while completing a server-side TOTP challenge", async () => {
    await prepareCallback();
    let sessionAttempts = 0;
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === config.tokenEndpoint) {
        return Promise.resolve(
          jsonResponse({
            access_token: "synthetic-access-token",
            token_type: "Bearer",
            expires_in: 300,
          }),
        );
      }
      if (url.includes("/v1/staff-identity/sessions")) {
        sessionAttempts += 1;
        expect(new Headers(init?.headers).get("Authorization")).toBe(
          "Bearer synthetic-access-token",
        );
        if (sessionAttempts === 1) {
          return Promise.resolve(
            jsonResponse(
              {
                error: {
                  code: "MFA_CHALLENGE_REQUIRED",
                  message: "请输入当前 TOTP 验证码后再建立会话。",
                },
              },
              false,
            ),
          );
        }
        expect(init?.body).toBe(JSON.stringify({ mfaCode: "123456" }));
        return Promise.resolve(
          jsonResponse({
            data: {
              sessionId: "session-1",
              expiresAt: "2026-09-08T13:00:00.000Z",
              workspaceRole: "DOCTOR",
            },
          }),
        );
      }
      return Promise.resolve(appBackgroundResponse(url));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<StaffAuthShell config={config} />);
    const input = await screen.findByLabelText("6 位验证码");
    fireEvent.change(input, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "验证并进入工作台" }));

    await waitFor(() => expect(sessionAttempts).toBe(2));
    expect(
      await screen.findByRole("heading", { name: "早上好，医生" }),
    ).toBeInTheDocument();
    expect(sessionStorage.length).toBe(0);
  });

  it("revokes the current server session before clearing the local login", async () => {
    await prepareCallback();
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === config.tokenEndpoint) {
        return Promise.resolve(
          jsonResponse({
            access_token: "synthetic-access-token",
            token_type: "Bearer",
            expires_in: 300,
          }),
        );
      }
      if (url.endsWith("/v1/staff-identity/sessions")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              sessionId: "session-1",
              expiresAt: "2026-09-08T13:00:00.000Z",
              workspaceRole: "DOCTOR",
            },
          }),
        );
      }
      if (url.endsWith("/v1/staff-identity/sessions/current/revoke")) {
        expect(new Headers(init?.headers).get("Authorization")).toBe(
          "Bearer synthetic-access-token",
        );
        return Promise.resolve(
          jsonResponse({ data: { sessionId: "session-1", status: "REVOKED" } }),
        );
      }
      return Promise.resolve(appBackgroundResponse(url));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<StaffAuthShell config={config} />);
    fireEvent.click(await screen.findByRole("button", { name: "退出登录" }));

    expect(
      await screen.findByRole("heading", { name: "员工安全登录" }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/staff-identity/sessions/current/revoke",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("mounts the nurse workspace from the server session role", async () => {
    await prepareCallback();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === config.tokenEndpoint) {
          return Promise.resolve(
            jsonResponse({
              access_token: "synthetic-access-token",
              token_type: "Bearer",
              expires_in: 300,
            }),
          );
        }
        if (url.includes("/v1/staff-identity/sessions")) {
          return Promise.resolve(
            jsonResponse({
              data: {
                sessionId: "session-nurse",
                expiresAt: "2026-09-08T13:00:00.000Z",
                workspaceRole: "NURSE",
              },
            }),
          );
        }
        return Promise.resolve(appBackgroundResponse(url));
      }),
    );

    render(<StaffAuthShell config={config} />);

    expect(
      await screen.findByRole("heading", { name: "早上好，护士" }),
    ).toBeInTheDocument();
    expect(screen.getByText("护士工作台 · 外壳")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "临床接诊" }),
    ).not.toBeInTheDocument();
  });

  it("fails closed when the session omits workspaceRole instead of defaulting to the doctor shell", async () => {
    await prepareCallback();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === config.tokenEndpoint) {
          return Promise.resolve(
            jsonResponse({
              access_token: "synthetic-access-token",
              token_type: "Bearer",
              expires_in: 300,
            }),
          );
        }
        if (url.includes("/v1/staff-identity/sessions")) {
          return Promise.resolve(
            jsonResponse({
              data: {
                sessionId: "session-1",
                expiresAt: "2026-09-08T13:00:00.000Z",
              },
            }),
          );
        }
        return Promise.resolve(appBackgroundResponse(url));
      }),
    );

    render(<StaffAuthShell config={config} />);

    expect(
      await screen.findByRole("heading", { name: "未进入诊疗工作台" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/不会默认进入医生工作台/)).toBeInTheDocument();
    expect(screen.queryByText("早上好，陈医生")).not.toBeInTheDocument();
  });

  it("restores a valid server session without repeating password login", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/v1/staff-identity/sessions/current")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              sessionId: "session-1",
              status: "ACTIVE",
              workspaceRole: "DOCTOR",
              tenantId: "tenant-a",
              clinicId: "clinic-a",
            },
          }),
        );
      }
      return Promise.resolve(appBackgroundResponse(url));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<StaffAuthShell config={config} />);

    expect(
      await screen.findByRole("heading", { name: "早上好，医生" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/姓名未建立 · 医生/)).toBeInTheDocument();
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/staff-identity/sessions/current",
      expect.objectContaining({ credentials: "same-origin" }),
    );
  });

  it.each(["restore", "callback"])(
    "shows only the server-reviewed staff name during %s and keeps it out of browser storage",
    async (flow) => {
      if (flow === "callback") await prepareCallback();
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL) => {
          const url = String(input);
          if (url === config.tokenEndpoint)
            return Promise.resolve(
              jsonResponse({
                access_token: "synthetic-access-token",
                token_type: "Bearer",
                expires_in: 300,
              }),
            );
          if (
            url.endsWith("/v1/staff-identity/sessions/current") ||
            url.endsWith("/v1/staff-identity/sessions")
          )
            return Promise.resolve(
              jsonResponse({
                data: {
                  sessionId: "controlled-session",
                  status: "ACTIVE",
                  workspaceRole: "DOCTOR",
                  tenantId: "tenant-a",
                  clinicId: "clinic-a",
                  operatorDisplayName: "受控审核医师",
                },
              }),
            );
          return Promise.resolve(appBackgroundResponse(url));
        }),
      );
      render(<StaffAuthShell config={config} />);
      expect(
        await screen.findByRole("heading", { name: "早上好，受控审核医师" }),
      ).toBeInTheDocument();
      expect(screen.getByText(/受控审核医师 · 医生/)).toBeInTheDocument();
      expect(JSON.stringify({ ...sessionStorage })).not.toContain(
        "受控审核医师",
      );
      expect(JSON.stringify({ ...localStorage })).not.toContain("受控审核医师");
    },
  );

  it("restores an authenticated doctor directly into the dedicated capture page", async () => {
    window.history.replaceState({}, "", "/scribe-capture");
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/v1/staff-identity/sessions/current")) {
          return Promise.resolve(
            jsonResponse({
              data: {
                sessionId: "session-1",
                status: "ACTIVE",
                workspaceRole: "DOCTOR",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
              },
            }),
          );
        }
        return Promise.resolve(appBackgroundResponse(url));
      }),
    );

    render(<StaffAuthShell config={config} />);

    expect(
      await screen.findByRole("heading", { name: "手机采音端" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("医生工作台")).not.toBeInTheDocument();
  });

  it("returns to signed-out when the recovered session was revoked", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/v1/staff-identity/sessions/current")) {
          return Promise.resolve(
            jsonResponse(
              {
                error: {
                  code: "SESSION_REVOKED",
                  message: "会话已撤销或已过期。",
                },
              },
              false,
            ),
          );
        }
        return Promise.resolve(appBackgroundResponse(url));
      }),
    );

    render(<StaffAuthShell allowLocalRoleSwitcher={false} config={config} />);

    expect(
      await screen.findByRole("heading", { name: "员工安全登录" }),
    ).toBeInTheDocument();
    expect(screen.getByText("会话已撤销或已过期。")).toBeInTheDocument();
    expect(screen.queryByText("早上好，陈医生")).not.toBeInTheDocument();
  });
});
