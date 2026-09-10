import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NurseVitalsPanel } from "./NurseVitalsPanel";

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("NurseVitalsPanel", () => {
  it("records a temperature through the existing encounter vital-signs contract", async () => {
    let recorded = false;
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/vital-signs") && init?.method === "POST") {
        recorded = true;
        expect(new Headers(init.headers).get("Idempotency-Key")).toMatch(
          /^vital-/,
        );
        expect(JSON.parse(String(init.body))).toMatchObject({
          code: "8310-5",
          unit: "Cel",
          value: 36.5,
        });
        return Promise.resolve(
          jsonResponse({
            data: {
              item: {
                id: "obs-1",
                version: "1",
                status: "final",
                code: "8310-5",
                value: 36.5,
                unit: "Cel",
                effectiveDateTime: "2026-09-10T06:00:00.000Z",
              },
            },
          }),
        );
      }
      if (url.includes("/patients/patient-7/vital-signs")) {
        expect(new Headers(init?.headers).get("X-Care-Encounter-Id")).toBe(
          "enc-7",
        );
        return Promise.resolve(
          jsonResponse({
            data: {
              items: recorded
                ? [
                    {
                      id: "obs-1",
                      version: "1",
                      status: "final",
                      code: "8310-5",
                      value: 36.5,
                      unit: "Cel",
                      effectiveDateTime: "2026-09-10T06:00:00.000Z",
                    },
                  ]
                : [],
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

    render(
      <NurseVitalsPanel
        encounter={{
          id: "enc-7",
          patientId: "patient-7",
          status: "in-progress",
          startedAt: "2026-09-10T05:00:00.000Z",
        }}
        onOpenQuickVisit={() => undefined}
      />,
    );

    expect(
      await screen.findByText("尚未录入生命体征。空结果不是无生命体征。"),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/数值/), {
      target: { value: "36.5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "录入生命体征" }));

    expect(await screen.findByText(/体温 36.5 Cel/)).toBeInTheDocument();
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          (call) =>
            String(call[0]).includes("/encounters/enc-7/vital-signs") &&
            call[1]?.method === "POST",
        ),
      ).toBe(true),
    );
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes("/clinical-history"),
      ),
    ).toBe(false);
  });
});
