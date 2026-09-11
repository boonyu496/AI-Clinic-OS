import { beforeEach, describe, expect, it, vi } from "vitest";
import { PostgresTodayTaskBoardAuditRepository } from "./today-task-board-audit-repository.js";

const query = vi.fn().mockResolvedValue({ rows: [] });
const repository = new PostgresTodayTaskBoardAuditRepository({ query });

describe("PostgresTodayTaskBoardAuditRepository", () => {
  beforeEach(() => query.mockClear());

  it("appends identifier-only read audit without clinical or financial payload", async () => {
    await repository.append({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "correlation-1",
      action: "TODAY_BOARD_READ",
      outcome: "SUCCEEDED",
      businessDate: "2026-09-11",
      operationId: "today-board:TODAY_BOARD_READ:correlation-1",
    });

    expect(query).toHaveBeenCalledOnce();
    const [sql, parameters] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("ops_today_task_board_audit_event");
    expect(parameters).toEqual(
      expect.arrayContaining([
        "tenant-a",
        "clinic-a",
        "TODAY_BOARD_READ:SUCCEEDED",
        "doctor-1",
        "DOCTOR",
        "correlation-1",
        "2026-09-11",
        "today-board:TODAY_BOARD_READ:correlation-1",
      ]),
    );
    expect(JSON.stringify(parameters)).not.toMatch(
      /SOAP|张三|amountMinor|quantity/,
    );
    expect(parameters[7]).toMatch(/^[a-f0-9]{64}$/);
  });
});
