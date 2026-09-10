import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GUEST_FONT_SCALE_STORAGE_KEY,
  readGuestFontScale,
} from "./font-scale-preference";
import { FontScaleControl } from "./FontScaleControl";
import { setClinicApiAccessToken } from "../api/clinic-api";

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.removeAttribute("data-font-scale");
  document.documentElement.style.removeProperty("--font-scale");
  setClinicApiAccessToken(undefined);
  vi.unstubAllGlobals();
});

describe("FontScaleControl", () => {
  it("shows labeled three-tier options and persists the guest choice locally", () => {
    render(<FontScaleControl />);

    expect(screen.getByText("字体大小")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "大号 19 像素" }));

    expect(document.documentElement.dataset.fontScale).toBe("large");
    expect(
      document.documentElement.style.getPropertyValue("--font-scale"),
    ).toBe("1.1875");
    expect(localStorage.getItem(GUEST_FONT_SCALE_STORAGE_KEY)).toBe("large");
    expect(readGuestFontScale()).toBe("large");
    expect(screen.getByText("当前：大号 19px")).toBeInTheDocument();
    expect(
      screen.getByText("快捷键 Ctrl+Alt++ / Ctrl+Alt+-"),
    ).toBeInTheDocument();
    expect(localStorage.getItem(GUEST_FONT_SCALE_STORAGE_KEY)).not.toMatch(
      /patient|token|Bearer/i,
    );
  });

  it("lets the keyboard move among the three labeled font tiers", () => {
    render(<FontScaleControl />);
    const extraLarge = screen.getByRole("radio", { name: "特大号 22 像素" });
    extraLarge.focus();
    fireEvent.click(extraLarge);

    expect(extraLarge).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.dataset.fontScale).toBe("extra-large");
  });

  it("loads the stored server preference after login without dropping the local fallback on failure", async () => {
    setClinicApiAccessToken("synthetic-access-token", Date.now() + 60_000);
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v1/display-preferences")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              preferences: {
                fontScale: "extra-large",
                label: "特大号",
                baseFontSizePx: 22,
                factor: "1.375",
                version: 3,
                updatedAt: "2026-09-10T02:00:00.000Z",
                source: "stored",
                contractVersion: "aci0110-font-scale-v1",
              },
            },
          }),
        );
      }
      return Promise.resolve(
        jsonResponse(
          { error: { code: "UNCONFIGURED", message: "未配置" } },
          false,
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<FontScaleControl persistToServer />);

    await waitFor(() =>
      expect(document.documentElement.dataset.fontScale).toBe("extra-large"),
    );
    expect(localStorage.getItem(GUEST_FONT_SCALE_STORAGE_KEY)).toBe(
      "extra-large",
    );
  });

  it("writes the chosen scale to the server after login without storing credentials", async () => {
    setClinicApiAccessToken("synthetic-access-token", Date.now() + 60_000);
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (
        url.includes("/v1/display-preferences") &&
        (!init?.method || init.method === "GET")
      ) {
        return Promise.resolve(
          jsonResponse({
            data: {
              preferences: {
                fontScale: "standard",
                label: "标准",
                baseFontSizePx: 16,
                factor: "1",
                version: 0,
                updatedAt: null,
                source: "default",
                contractVersion: "aci0110-font-scale-v1",
              },
            },
          }),
        );
      }
      if (url.includes("/v1/display-preferences") && init?.method === "PUT") {
        expect(JSON.parse(String(init.body))).toEqual({
          fontScale: "large",
          expectedVersion: 0,
        });
        expect(new Headers(init.headers).get("Idempotency-Key")).toMatch(
          /^[A-Za-z0-9._:-]{8,128}$/,
        );
        return Promise.resolve(
          jsonResponse({
            data: {
              preferences: {
                fontScale: "large",
                label: "大号",
                baseFontSizePx: 19,
                factor: "1.1875",
                version: 1,
                updatedAt: "2026-09-10T02:10:00.000Z",
                source: "stored",
                contractVersion: "aci0110-font-scale-v1",
              },
            },
          }),
        );
      }
      return Promise.resolve(
        jsonResponse(
          { error: { code: "UNCONFIGURED", message: "未配置" } },
          false,
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<FontScaleControl persistToServer />);
    fireEvent.click(screen.getByRole("radio", { name: "大号 19 像素" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/display-preferences",
        expect.objectContaining({ method: "PUT" }),
      ),
    );
    expect(localStorage.getItem(GUEST_FONT_SCALE_STORAGE_KEY)).toBe("large");
  });

  it("keeps the local scale and shows a text status when server sync fails", async () => {
    localStorage.setItem(GUEST_FONT_SCALE_STORAGE_KEY, "large");
    setClinicApiAccessToken("synthetic-access-token", Date.now() + 60_000);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: "DISPLAY_PREFERENCES_UNCONFIGURED",
              message: "显示偏好仓储尚未配置。",
            },
          },
          false,
        ),
      ),
    );

    render(<FontScaleControl persistToServer />);

    expect(
      await screen.findByRole("status", {
        name: "显示偏好未能同步，当前使用本机档位",
      }),
    ).toBeInTheDocument();
    expect(document.documentElement.dataset.fontScale).toBe("large");
  });

  it("steps through the three tiers with Ctrl+Alt++ and Ctrl+Alt+-", () => {
    render(<FontScaleControl />);
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "=",
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(document.documentElement.dataset.fontScale).toBe("large");
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "+",
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(document.documentElement.dataset.fontScale).toBe("extra-large");
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "+",
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(document.documentElement.dataset.fontScale).toBe("extra-large");
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "-",
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(document.documentElement.dataset.fontScale).toBe("large");
    expect(localStorage.getItem(GUEST_FONT_SCALE_STORAGE_KEY)).toBe("large");
  });
});
