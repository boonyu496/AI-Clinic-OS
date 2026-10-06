import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getDoctorWorkspace,
  getTodayBoardVisitHeaders,
} from "../api/clinic-api";
import { useTodayBoardVisitHeaders } from "./today-board-visit-headers";

vi.mock("../api/clinic-api", () => ({
  getTodayBoardVisitHeaders: vi.fn(),
  getDoctorWorkspace: vi.fn(),
}));

afterEach(() => vi.clearAllMocks());

describe("today board visit headers", () => {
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
    await waitFor(() => expect(result.current["enc-0"]?.status).toBe("ready"));
    expect(result.current["enc-30"]?.status).toBe("unavailable");
    expect(getTodayBoardVisitHeaders).toHaveBeenCalledTimes(2);
    expect(getDoctorWorkspace).not.toHaveBeenCalled();
  });
});
