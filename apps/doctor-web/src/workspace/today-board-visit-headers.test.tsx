import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getDoctorWorkspace,
  getTodayBoardVisitHeaders,
} from "../api/clinic-api";
import {
  useTodayBoardVisitHeaders,
  visitHeaderForTask,
  visiblePatientName,
} from "./today-board-visit-headers";

vi.mock("../api/clinic-api", () => ({
  getTodayBoardVisitHeaders: vi.fn(),
  getDoctorWorkspace: vi.fn(),
}));

afterEach(() => vi.clearAllMocks());

describe("today board visit headers", () => {
  function visit(encounterId: string) {
    return {
      encounterId,
      patient: {
        id: `pat-${encounterId}`,
        displayName: "受控患者",
        identityConfirmation: "not-recorded" as const,
      },
      encounter: {
        id: encounterId,
        patientId: `pat-${encounterId}`,
        status: "in-progress" as const,
        startedAt: "2026-10-08T00:00:00Z",
      },
    };
  }

  it("recovers 145 tasks with bounded batches and retains successful names", async () => {
    const ids = Array.from({ length: 145 }, (_, i) => `enc-${i}`);
    let recovered = false;
    vi.mocked(getTodayBoardVisitHeaders).mockImplementation(async (batch) => {
      if (!recovered && batch[0] === "enc-30")
        throw new Error("controlled dependency failure");
      return batch.map(visit);
    });
    const { result } = renderHook(() =>
      useTodayBoardVisitHeaders([...ids, ids[0]!]),
    );
    await waitFor(() =>
      expect(result.current.headers["enc-144"]?.status).toBe("ready"),
    );
    expect(getTodayBoardVisitHeaders).toHaveBeenCalledTimes(5);
    expect(result.current.headers["enc-30"]?.status).toBe("unavailable");
    const retained = result.current.headers["enc-0"];
    recovered = true;
    act(() => result.current.retryUnavailable());
    await waitFor(() =>
      expect(result.current.headers["enc-30"]?.status).toBe("ready"),
    );
    expect(result.current.headers["enc-0"]).toBe(retained);
    expect(getTodayBoardVisitHeaders).toHaveBeenCalledTimes(6);
    expect(vi.mocked(getTodayBoardVisitHeaders).mock.calls.at(-1)?.[0]).toEqual(
      ids.slice(30, 60),
    );
    act(() => result.current.retryUnavailable());
    expect(getTodayBoardVisitHeaders).toHaveBeenCalledTimes(6);
    expect(getDoctorWorkspace).not.toHaveBeenCalled();
  });

  it("ignores a late response after switching tasks and reloads a returning set after retries", async () => {
    let finishOld!: (rows: ReturnType<typeof visit>[]) => void;
    vi.mocked(getTodayBoardVisitHeaders).mockImplementation((ids) =>
      ids[0] === "old"
        ? new Promise((resolve) => {
            finishOld = resolve;
          })
        : Promise.resolve(ids.map(visit)),
    );
    const { result, rerender } = renderHook(
      ({ ids }) => useTodayBoardVisitHeaders(ids),
      { initialProps: { ids: ["old"] } },
    );
    rerender({ ids: ["new"] });
    await waitFor(() =>
      expect(result.current.headers.new?.status).toBe("ready"),
    );
    await act(async () => finishOld([visit("old")]));
    expect(result.current.headers.old).toBeUndefined();
    rerender({ ids: [] });
    expect(result.current.headers).toEqual({});
  });

  it("reloads all returning tasks rather than replaying a stale retry subset", async () => {
    let firstFailure = true;
    vi.mocked(getTodayBoardVisitHeaders).mockImplementation(async (ids) => {
      if (firstFailure && ids[0] === "a") {
        firstFailure = false;
        return [visit("a")];
      }
      return ids.map(visit);
    });
    const { result, rerender } = renderHook(
      ({ ids }) => useTodayBoardVisitHeaders(ids),
      { initialProps: { ids: ["a", "b"] } },
    );
    await waitFor(() =>
      expect(result.current.headers.b?.status).toBe("unavailable"),
    );
    act(() => result.current.retryUnavailable());
    await waitFor(() => expect(result.current.headers.b?.status).toBe("ready"));
    rerender({ ids: ["c"] });
    await waitFor(() => expect(result.current.headers.c?.status).toBe("ready"));
    rerender({ ids: ["a", "b"] });
    await waitFor(() => expect(result.current.headers.a?.status).toBe("ready"));
    expect(vi.mocked(getTodayBoardVisitHeaders).mock.calls.at(-1)?.[0]).toEqual(
      ["a", "b"],
    );
  });

  it("rejects mismatched response identities and task bindings without guessing a patient", async () => {
    const wrong = visit("enc-a");
    wrong.encounter.patientId = "pat-other";
    vi.mocked(getTodayBoardVisitHeaders).mockResolvedValue([wrong]);
    const { result } = renderHook(() => useTodayBoardVisitHeaders(["enc-a"]));
    await waitFor(() =>
      expect(result.current.headers["enc-a"]?.status).toBe("unavailable"),
    );
    const good = visit("enc-a");
    expect(
      visitHeaderForTask(
        {
          status: "ready",
          displayName: good.patient.displayName,
          patient: good.patient,
          encounter: good.encounter,
        },
        { encounterId: "enc-a", patientId: "pat-other" },
      ),
    ).toEqual({ status: "unavailable" });
    expect(visiblePatientName("94db7a09-86b8-3654-c1fb-a0fb53736980")).toBe(
      "未命名患者",
    );
    expect(visiblePatientName(" ")).toBe("未命名患者");
  });

  it("keeps successful batches and does not fan out to one workspace read per failed row", async () => {
    const ids = Array.from({ length: 31 }, (_, index) => `enc-${index}`);
    vi.mocked(getTodayBoardVisitHeaders).mockImplementation(async (batch) => {
      if (batch[0] === "enc-30") throw new Error("batch unavailable");
      return [
        {
          encounterId: "enc-0",
          patient: {
            id: "pat-0",
            displayName: "张三",
            identityConfirmation: "not-recorded",
          },
          encounter: {
            id: "enc-0",
            patientId: "pat-0",
            status: "in-progress",
            startedAt: "2026-10-06T00:00:00Z",
          },
        },
      ];
    });
    const { result } = renderHook(() => useTodayBoardVisitHeaders(ids));
    await waitFor(() =>
      expect(result.current.headers["enc-0"]?.status).toBe("ready"),
    );
    expect(result.current.headers["enc-30"]?.status).toBe("unavailable");
    expect(getTodayBoardVisitHeaders).toHaveBeenCalledTimes(2);
    expect(getDoctorWorkspace).not.toHaveBeenCalled();
  });
});
