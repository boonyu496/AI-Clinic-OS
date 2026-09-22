import { describe, expect, it, vi } from "vitest";
import { projectTodayTask } from "../domain/today-task-board.js";
import { PostgresTodayTaskProjectionRepository } from "./today-task-projection-repository.js";

describe("PostgresTodayTaskProjectionRepository", () => {
  it("lists open rows for the requested tenant, clinic and business date only", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          tenant_id: "tenant-a",
          clinic_id: "clinic-a",
          business_date: "2026-09-08",
          task_kind: "CHARGE_PENDING",
          exception_code: null,
          source_kind: "CHARGE",
          source_id: "chg-1",
          encounter_id: "enc-1",
          patient_id: "pat-1",
          status: "OPEN",
          opened_at: new Date("2026-09-08T01:00:00.000Z"),
          closed_at: null,
        },
      ],
    });
    const repository = new PostgresTodayTaskProjectionRepository({ query });
    const tasks = await repository.listOpen(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "2026-09-08",
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("ops_today_task_projection"),
      ["tenant-a", "clinic-a", "2026-09-08"],
    );
    const sql = String(query.mock.calls[0]?.[0]);
    expect(sql).toContain("business_date <= $3::date");
    expect(sql).toContain("WAITING_INTAKE");
    expect(sql).toContain("FOLLOW_UP");
    expect(sql).toContain("business_date = $3::date");
    expect(tasks).toEqual([
      projectTodayTask({
        id: "11111111-1111-4111-8111-111111111111",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        businessDate: "2026-09-08",
        kind: "CHARGE_PENDING",
        sourceKind: "CHARGE",
        sourceId: "chg-1",
        encounterId: "enc-1",
        patientId: "pat-1",
        status: "OPEN",
        openedAt: "2026-09-08T01:00:00.000Z",
      }),
    ]);
    expect(JSON.stringify(tasks)).not.toMatch(/SOAP|amountMinor|quantity/);
  });
});
