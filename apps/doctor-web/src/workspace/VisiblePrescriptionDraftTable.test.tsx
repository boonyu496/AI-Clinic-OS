import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VisiblePrescriptionDraftTable } from "./VisiblePrescriptionDraftTable";
import { visibleDraftCopy } from "./visible-prescription-draft";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function line(id: string, name: string) {
  return {
    lineId: id,
    catalogItemId: `cat-${id}`,
    drugCode: id,
    drugDisplayName: name,
    allergenCodes: [],
    doseAmount: "500",
    doseUnit: "mg",
    doseUnitLabel: "毫克",
    route: "oral",
    routeLabel: "口服",
    frequency: "tid",
    frequencyLabel: "一日三次",
    durationDays: "3",
    totalQuantity: "9",
    dispensingUnit: "tablet",
    dispensingUnitLabel: "片",
  };
}

function draft(lines: ReturnType<typeof line>[], updatedAt: string) {
  return {
    id: "rx-1",
    encounterId: "encounter-7",
    patientId: "patient-7",
    status: "DRAFT_AI_GENERATED" as const,
    version: 1,
    lines,
    signGate: { allowed: false, code: "DRAFT", message: "草稿" },
    uiCopy: {},
    updatedAt,
  };
}

describe("VisiblePrescriptionDraftTable", () => {
  it("shows the formal draft after apply reload and does not keep a second local list", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (
        String(url).includes("/prescription") &&
        !String(url).includes("save")
      ) {
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: draft(
                [line("l4-ok", "对乙酰氨基酚")],
                "2026-09-17T12:00:00.000Z",
              ),
            },
          }),
        };
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const snapshots: Array<{ loadState: string; name?: string }> = [];
    const { rerender } = render(
      <VisiblePrescriptionDraftTable
        encounterId="encounter-7"
        reloadToken={0}
        onSnapshot={(snapshot) => {
          snapshots.push({
            loadState: snapshot.loadState,
            ...(snapshot.draft?.lines[0]?.drugDisplayName
              ? { name: snapshot.draft.lines[0].drugDisplayName }
              : {}),
          });
        }}
      />,
    );
    await screen.findByText("对乙酰氨基酚");
    expect(screen.queryByText(/氨氯地平/)).not.toBeInTheDocument();
    expect(
      screen.getAllByText(visibleDraftCopy.amountUnknown).length,
    ).toBeGreaterThan(0);

    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/prescription")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: draft(
                [line("l4-ok", "对乙酰氨基酚")],
                "2026-09-17T12:01:00.000Z",
              ),
            },
          }),
        };
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    rerender(
      <VisiblePrescriptionDraftTable
        encounterId="encounter-7"
        reloadToken={1}
        onSnapshot={(snapshot) => {
          snapshots.push({
            loadState: snapshot.loadState,
            ...(snapshot.draft?.lines[0]?.drugDisplayName
              ? { name: snapshot.draft.lines[0].drugDisplayName }
              : {}),
          });
        }}
      />,
    );
    await waitFor(() => {
      expect(snapshots.some((item) => item.name === "对乙酰氨基酚")).toBe(true);
    });
    expect(screen.getByText("对乙酰氨基酚")).toBeInTheDocument();
  });

  it("deletes through the draft API instead of a local-only table", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (
        String(url).includes("/prescription") &&
        (init?.method === "PUT" || init?.method === "POST")
      ) {
        const body = JSON.parse(String(init.body ?? "{}")) as {
          lines?: Array<{ lineId: string }>;
        };
        expect(body.lines ?? []).toEqual([]);
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: draft([], "2026-09-17T12:02:00.000Z"),
            },
          }),
        };
      }
      if (String(url).includes("/prescription")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: draft(
                [line("keep", "对乙酰氨基酚")],
                "2026-09-17T12:00:00.000Z",
              ),
            },
          }),
        };
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <VisiblePrescriptionDraftTable
        encounterId="encounter-7"
        reloadToken={0}
      />,
    );
    await screen.findByText("对乙酰氨基酚");
    fireEvent.click(screen.getByRole("button", { name: "删除" }));
    await waitFor(() => {
      expect(screen.getByText(visibleDraftCopy.empty)).toBeInTheDocument();
    });
    expect(
      fetchMock.mock.calls.some(
        (call) =>
          String(call[0]).includes("/prescription") &&
          (call[1]?.method === "PUT" || call[1]?.method === "POST"),
      ),
    ).toBe(true);
  });
});
