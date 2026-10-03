import { describe, expect, it } from "vitest";
import { UnconfiguredTodayTaskBoardProvider } from "./unconfigured-today-task-board-provider.js";

describe("UnconfiguredTodayTaskBoardProvider", () => {
  it("fails closed without inventing work items", async () => {
    const provider = new UnconfiguredTodayTaskBoardProvider();
    await expect(
      provider.listBoard(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        { businessDate: "2026-09-08" },
      ),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "TODAY_BOARD_UNCONFIGURED",
    });
  });
});
