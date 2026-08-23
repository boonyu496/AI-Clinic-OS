import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App, safeSignInPath } from "./App";

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

function successfulBootstrap(
  overrides: (
    url: string,
    options?: RequestInit,
  ) => Response | undefined = () => undefined,
) {
  return vi.fn((url: string, options?: RequestInit) => {
    const override = overrides(url, options);
    if (override) return Promise.resolve(override);
    if (url === "/api/v1/internal-workspaces/doctor") {
      return Promise.resolve(
        jsonResponse({
          data: {
            workspace: {
              id: "doctor",
              route: "/doctor",
              state: "PROTECTED_SHELL",
            },
          },
        }),
      );
    }
    if (url === "/api/v1/display-preferences") {
      return Promise.resolve(
        jsonResponse({
          data: {
            fontSize: "STANDARD",
            bodyFontSizePx: 14,
            version: 0,
            source: "DEFAULT",
          },
        }),
      );
    }
    if (url === "/api/health/ready") {
      return Promise.resolve(
        jsonResponse({
          status: "ok",
          checks: { clinicalPlatform: "ok" },
        }),
      );
    }
    throw new Error(`Unexpected request: ${url}`);
  });
}

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("data-clinic-font-size");
  vi.unstubAllGlobals();
});

describe("ACI-0111 staff access and patient-search accessibility", () => {
  it("accepts only same-origin relative sign-in paths", () => {
    expect(safeSignInPath("/auth/login?returnTo=%2Fdoctor")).toBe(
      "/auth/login?returnTo=%2Fdoctor",
    );
    expect(safeSignInPath("//evil.example/login")).toBeUndefined();
    expect(safeSignInPath("https://evil.example/login")).toBeUndefined();
    expect(safeSignInPath("javascript:alert(1)")).toBeUndefined();
  });

  it("shows a fail-closed employee access page without collecting credentials", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url === "/api/v1/internal-workspaces/doctor") {
          return Promise.resolve(
            jsonResponse(
              {
                error: {
                  code: "AUTHENTICATION_REQUIRED",
                  message: "需要员工身份认证。",
                },
              },
              false,
            ),
          );
        }
        throw new Error(`Unexpected request: ${url}`);
      }),
    );

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "员工登录" }),
    ).toBeInTheDocument();
    expect(screen.getByText("登录入口尚未配置")).toBeInTheDocument();
    expect(screen.queryByLabelText(/密码|口令|验证码/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /登录/ }),
    ).not.toBeInTheDocument();
  });

  it("loads and persists only the controlled 14/16/18px font tiers", async () => {
    const fetchMock = successfulBootstrap((url, options) => {
      if (
        url === "/api/v1/display-preferences" &&
        (options?.method ?? "GET") === "GET"
      ) {
        return jsonResponse({
          data: {
            fontSize: "LARGE",
            bodyFontSizePx: 16,
            version: 3,
            source: "PERSISTED",
          },
        });
      }
      if (url === "/api/v1/display-preferences" && options?.method === "PUT") {
        return jsonResponse({
          data: {
            fontSize: "EXTRA_LARGE",
            bodyFontSizePx: 18,
            version: 4,
            source: "PERSISTED",
          },
        });
      }
      return undefined;
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    await screen.findByRole("heading", { name: "早上好，陈医生" });
    await waitFor(() =>
      expect(document.documentElement.dataset.clinicFontSize).toBe("LARGE"),
    );
    fireEvent.change(screen.getByLabelText("字体大小"), {
      target: { value: "EXTRA_LARGE" },
    });
    await waitFor(() =>
      expect(document.documentElement.dataset.clinicFontSize).toBe(
        "EXTRA_LARGE",
      ),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/display-preferences",
      expect.objectContaining({
        method: "PUT",
        headers: expect.objectContaining({
          "Idempotency-Key": expect.stringMatching(/^display-preference-/),
        }),
      }),
    );
  });

  it("contains modal focus, closes on Escape and restores the trigger", async () => {
    vi.stubGlobal("fetch", successfulBootstrap());
    render(<App />);
    await screen.findByRole("heading", { name: "早上好，陈医生" });
    const trigger = screen.getByRole("button", { name: "＋ 直接接诊" });
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "直接接诊" });
    const name = screen.getByLabelText("姓名");
    await waitFor(() => expect(name).toHaveFocus());
    screen.getByRole("button", { name: "关闭直接接诊" }).focus();
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "搜索历史患者" })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "直接接诊" })).toBeNull();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("focuses validation errors and announces patient-search results", async () => {
    vi.stubGlobal(
      "fetch",
      successfulBootstrap((url) => {
        if (url.startsWith("/api/v1/patients/search")) {
          return jsonResponse({ data: { candidates: [] } });
        }
        return undefined;
      }),
    );
    render(<App />);
    await screen.findByRole("heading", { name: "早上好，陈医生" });
    await screen.findByText("● 临床平台就绪");
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));
    fireEvent.click(screen.getByRole("button", { name: "搜索历史患者" }));
    await waitFor(() =>
      expect(
        screen.getByText("请至少输入姓名、手机号或患者号。"),
      ).toHaveFocus(),
    );

    fireEvent.change(screen.getByLabelText("姓名"), {
      target: { value: "合成患者" },
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索历史患者" }));
    expect(await screen.findByText("未找到历史患者")).toHaveAttribute(
      "aria-live",
      "polite",
    );
    expect(
      screen.getByRole("button", { name: "创建新患者并接诊" }),
    ).toBeEnabled();
  });
});
