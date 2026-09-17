import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VisiblePrescriptionDraftTable } from "./VisiblePrescriptionDraftTable";
import {
  draftDeleteOperationKey,
  visibleDraftCopy,
} from "./visible-prescription-draft";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function namedButton(name: string, index = 0) {
  const button = screen.getAllByRole("button", { name })[index];
  if (!button) {
    throw new Error(`missing button ${name} at ${index}`);
  }
  return button;
}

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

function rejectEmptyLinesPut(url: string, init: RequestInit | undefined) {
  if (
    String(url).includes("/prescription-draft") &&
    (init?.method === "PUT" || init?.method === "POST")
  ) {
    const body = JSON.parse(String(init.body ?? "{}")) as {
      lines?: unknown[];
    };
    if (!Array.isArray(body.lines) || body.lines.length < 1) {
      return jsonResponse(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "处方草稿至少需要一行。",
          },
        },
        false,
        400,
      );
    }
  }
  return undefined;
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

  it("does not PUT an empty lines array when only one draft row remains", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const rejected = rejectEmptyLinesPut(url, init);
      if (rejected) return rejected;
      if (
        String(url).includes("/prescription-draft") &&
        (init?.method === "PUT" || init?.method === "POST")
      ) {
        throw new Error("last-line delete must not PUT");
      }
      if (String(url).includes("/prescription-draft")) {
        return jsonResponse({
          data: {
            prescription: draft(
              [line("keep", "对乙酰氨基酚")],
              "2026-09-17T12:00:00.000Z",
            ),
          },
        });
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
    const remove = screen.getByRole("button", { name: "删除" });
    expect(remove).toBeDisabled();
    expect(remove).toHaveAttribute(
      "title",
      visibleDraftCopy.lastLineDeleteDisabled,
    );
    fireEvent.click(remove);
    expect(
      fetchMock.mock.calls.some(
        (call) => call[1]?.method === "PUT" || call[1]?.method === "POST",
      ),
    ).toBe(false);
    expect(screen.getByText("对乙酰氨基酚")).toBeInTheDocument();
  });

  it("deletes one of two lines through the draft API with a stable operation key", async () => {
    const keys: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const rejected = rejectEmptyLinesPut(url, init);
      if (rejected) return rejected;
      if (
        String(url).includes("/prescription-draft") &&
        (init?.method === "PUT" || init?.method === "POST")
      ) {
        const body = JSON.parse(String(init.body ?? "{}")) as {
          lines?: Array<{ lineId: string }>;
        };
        expect(body.lines?.map((item) => item.lineId)).toEqual(["keep"]);
        const header = new Headers(init.headers);
        keys.push(header.get("Idempotency-Key") ?? "");
        return jsonResponse({
          data: {
            prescription: draft(
              [line("keep", "对乙酰氨基酚")],
              "2026-09-17T12:02:00.000Z",
              { version: 2 },
            ),
          },
        });
      }
      if (String(url).includes("/prescription-draft")) {
        return jsonResponse({
          data: {
            prescription: draft(
              [line("keep", "对乙酰氨基酚"), line("drop", "布洛芬")],
              "2026-09-17T12:00:00.000Z",
            ),
          },
        });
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
    await screen.findByText("布洛芬");
    fireEvent.click(namedButton("删除", 1));
    await waitFor(() => {
      expect(screen.queryByText("布洛芬")).not.toBeInTheDocument();
    });
    expect(screen.getByText("对乙酰氨基酚")).toBeInTheDocument();
    expect(keys).toEqual([draftDeleteOperationKey("encounter-7", "drop", 1)]);
  });

  it("does not enable delete for SIGNED or DECLINED drafts", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT" || init?.method === "POST") {
        throw new Error("signed draft must not be rewritten");
      }
      return jsonResponse({
        data: {
          prescription: draft(
            [line("keep", "对乙酰氨基酚"), line("drop", "布洛芬")],
            "2026-09-17T12:00:00.000Z",
            { status: "SIGNED" },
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
    for (const button of screen.getAllByRole("button", { name: "删除" })) {
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute("title", visibleDraftCopy.signedReadOnly);
    }
  });

  it("keeps original rows after a definite 4xx write rejection", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const rejected = rejectEmptyLinesPut(url, init);
      if (rejected) return rejected;
      if (
        String(url).includes("/prescription-draft") &&
        (init?.method === "PUT" || init?.method === "POST")
      ) {
        return jsonResponse(
          {
            error: {
              code: "PRESCRIPTION_VERSION_CONFLICT",
              message: "处方草稿版本已变化，请刷新后重试。",
            },
          },
          false,
          409,
        );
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
    fireEvent.click(namedButton("删除", 1));
    expect(
      await screen.findByText("处方草稿版本已变化，请刷新后重试。"),
    ).toBeInTheDocument();
    expect(screen.getByText("对乙酰氨基酚")).toBeInTheDocument();
    expect(screen.getByText("布洛芬")).toBeInTheDocument();
    expect(
      screen.queryByText(visibleDraftCopy.outcomeUnknown),
    ).not.toBeInTheDocument();
  });

  it("timeout-after-commit uses GET as source of truth and one operation key", async () => {
    const keys: string[] = [];
    let putCalls = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const rejected = rejectEmptyLinesPut(url, init);
      if (rejected) return rejected;
      if (
        String(url).includes("/prescription-draft") &&
        (init?.method === "PUT" || init?.method === "POST")
      ) {
        putCalls += 1;
        const header = new Headers(init.headers);
        keys.push(header.get("Idempotency-Key") ?? "");
        throw new TypeError("Failed to fetch");
      }
      if (String(url).includes("/prescription-draft")) {
        if (putCalls > 0) {
          return jsonResponse({
            data: {
              prescription: draft(
                [line("keep", "对乙酰氨基酚")],
                "2026-09-17T12:03:00.000Z",
                { version: 2 },
              ),
            },
          });
        }
        return jsonResponse({
          data: {
            prescription: draft(
              [line("keep", "对乙酰氨基酚"), line("drop", "布洛芬")],
              "2026-09-17T12:00:00.000Z",
            ),
          },
        });
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const snapshots: string[] = [];
    render(
      <VisiblePrescriptionDraftTable
        encounterId="encounter-7"
        reloadToken={0}
        onSnapshot={(snapshot) => snapshots.push(snapshot.loadState)}
      />,
    );
    await screen.findByText("布洛芬");
    fireEvent.click(namedButton("删除", 1));
    fireEvent.click(namedButton("删除", 1));
    await waitFor(() => {
      expect(snapshots).toContain("unverifiable");
    });
    await waitFor(() => {
      expect(screen.queryByText("布洛芬")).not.toBeInTheDocument();
    });
    expect(putCalls).toBe(1);
    expect(keys).toEqual([draftDeleteOperationKey("encounter-7", "drop", 1)]);
    expect(screen.queryByText(/草稿已同步/)).not.toBeInTheDocument();
  });

  it("keeps the unverifiable lock until GET returns and reuses the same key", async () => {
    const keys: string[] = [];
    let putCalls = 0;
    let releaseGet: (() => void) | undefined;
    const heldGet = new Promise<void>((resolve) => {
      releaseGet = resolve;
    });
    const twoLines = draft(
      [line("keep", "对乙酰氨基酚"), line("drop", "布洛芬")],
      "2026-09-17T12:00:00.000Z",
    );
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const rejected = rejectEmptyLinesPut(url, init);
      if (rejected) return rejected;
      if (
        String(url).includes("/prescription-draft") &&
        (init?.method === "PUT" || init?.method === "POST")
      ) {
        putCalls += 1;
        const header = new Headers(init.headers);
        keys.push(header.get("Idempotency-Key") ?? "");
        throw new TypeError("Failed to fetch");
      }
      if (String(url).includes("/prescription-draft")) {
        if (putCalls > 0) {
          await heldGet;
        }
        return jsonResponse({ data: { prescription: twoLines } });
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const snapshots: string[] = [];
    render(
      <VisiblePrescriptionDraftTable
        encounterId="encounter-7"
        reloadToken={0}
        onSnapshot={(snapshot) => snapshots.push(snapshot.loadState)}
      />,
    );
    await screen.findByText("布洛芬");
    fireEvent.click(namedButton("删除", 1));
    expect(
      await screen.findByText(visibleDraftCopy.outcomeUnknown),
    ).toBeInTheDocument();
    for (const button of screen.getAllByRole("button", { name: "删除" })) {
      expect(button).toBeDisabled();
    }
    fireEvent.click(namedButton("删除", 1));
    expect(putCalls).toBe(1);
    releaseGet?.();
    await waitFor(() => {
      expect(namedButton("删除", 1)).not.toBeDisabled();
    });
    fireEvent.click(namedButton("删除", 1));
    await waitFor(() => {
      expect(putCalls).toBe(2);
    });
    expect(keys).toEqual([
      draftDeleteOperationKey("encounter-7", "drop", 1),
      draftDeleteOperationKey("encounter-7", "drop", 1),
    ]);
    expect(snapshots).toContain("unverifiable");
  });
});
