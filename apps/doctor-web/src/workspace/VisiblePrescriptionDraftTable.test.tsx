import { cleanup, render, screen, waitFor } from "@testing-library/react";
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

function draft(
  lines: ReturnType<typeof line>[],
  updatedAt: string,
  extras: {
    status?: "DRAFT" | "DRAFT_AI_GENERATED" | "SIGNED" | "DECLINED";
    version?: number;
  } = {},
) {
  return {
    id: "rx-1",
    encounterId: "encounter-7",
    patientId: "patient-7",
    status: extras.status ?? ("DRAFT_AI_GENERATED" as const),
    version: extras.version ?? 1,
    lines,
    signGate: { allowed: false, code: "DRAFT", message: "草稿" },
    uiCopy: {},
    updatedAt,
  };
}

function jsonResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: async () => body,
  };
}

describe("VisiblePrescriptionDraftTable", () => {
  it("shows the formal draft after apply reload and does not keep a second local list", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (
        String(url).includes("/prescription") &&
        !String(url).includes("save")
      ) {
        return jsonResponse({
          data: {
            prescription: draft(
              [line("l4-ok", "对乙酰氨基酚")],
              "2026-09-17T12:00:00.000Z",
            ),
          },
        });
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
    expect(
      screen.getByText(visibleDraftCopy.tableReadOnly),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "删除" }),
    ).not.toBeInTheDocument();

    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/prescription")) {
        return jsonResponse({
          data: {
            prescription: draft(
              [line("l4-ok", "对乙酰氨基酚")],
              "2026-09-17T12:01:00.000Z",
            ),
          },
        });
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

  it("never PUTs from the visible table even when more than one draft row exists", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT" || init?.method === "POST") {
        throw new Error("visible table must not write");
      }
      return jsonResponse({
        data: {
          prescription: draft(
            [line("keep", "对乙酰氨基酚"), line("drop", "布洛芬")],
            "2026-09-17T12:00:00.000Z",
          ),
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <VisiblePrescriptionDraftTable
        encounterId="encounter-7"
        reloadToken={0}
      />,
    );
    await screen.findByText("布洛芬");
    expect(
      screen.queryByRole("button", { name: "删除" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText(visibleDraftCopy.readOnlyStatus).length).toBe(2);
    expect(
      fetchMock.mock.calls.some(
        (call) => call[1]?.method === "PUT" || call[1]?.method === "POST",
      ),
    ).toBe(false);
  });

  it("keeps GET-only loading when an encounter write gate is locked", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT" || init?.method === "POST") {
        throw new Error("locked table must not write");
      }
      return jsonResponse({
        data: {
          prescription: draft(
            [line("keep", "对乙酰氨基酚")],
            "2026-09-17T12:00:00.000Z",
          ),
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <VisiblePrescriptionDraftTable
        encounterId="encounter-7"
        reloadToken={0}
        writeLocked
      />,
    );
    await screen.findByText("对乙酰氨基酚");
    expect(screen.getByRole("alert").textContent).toMatch(/待核实/);
    expect(
      screen.queryByRole("button", { name: "删除" }),
    ).not.toBeInTheDocument();
  });

  it("renders formal signed banner and status without draft copy when status is SIGNED", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: {
          prescription: draft(
            [line("signed-drug", "对乙酰氨基酚片")],
            "2026-09-17T12:00:00.000Z",
            { status: "SIGNED" },
          ),
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <VisiblePrescriptionDraftTable
        encounterId="encounter-7"
        reloadToken={0}
      />,
    );
    await screen.findByText("对乙酰氨基酚片");
    expect(screen.getByText(/已签署正式处方 \(SIGNED\)/)).toBeInTheDocument();
    expect(screen.getByText("已签署 (SIGNED)")).toBeInTheDocument();
    expect(screen.getByText("待收费核算")).toBeInTheDocument();
    expect(screen.queryByText(/处方草稿/)).not.toBeInTheDocument();
    expect(screen.queryByText(/非正式/)).not.toBeInTheDocument();
  });
});
