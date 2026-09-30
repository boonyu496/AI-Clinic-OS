import type { FastifyInstance } from "fastify";
import { InMemoryTodayTaskBoardAuditRepository } from "../adapters/today-board/in-memory-today-task-board-audit-repository.js";
import {
  InMemoryTodayTaskBoardProvider,
  InMemoryTodayTaskProjectionRepository,
} from "../adapters/today-board/in-memory-today-task-board.js";

export function todayBoardRouteFixture(now: Date) {
  const repository = new InMemoryTodayTaskProjectionRepository();
  const audit = new InMemoryTodayTaskBoardAuditRepository();
  return {
    repository,
    audit,
    options: {
      now: () => now,
      todayTaskProjectionRepository: repository,
      todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(
        repository,
        () => now,
        undefined,
        {
          getReconciliationSummary: async () => ({
            varianceMinor: 0,
            postedChargeCount: 0,
            netCashDrawerMinor: 0,
          }),
        },
      ),
      todayTaskBoardAuditRepository: audit,
    },
    async counts(app: FastifyInstance, date: string) {
      const response = await app.inject({
        method: "GET",
        url: `/v1/ops/today-board?date=${date}`,
        headers: { "x-tenant-id": "tenant-a", "x-clinic-id": "clinic-a" },
      });
      if (response.statusCode !== 200) {
        throw new Error(`today-board route returned ${response.statusCode}`);
      }
      return response.json().data.board.counts as {
        waitingIntake: number;
        noteUnsigned: number;
        rxUnsigned: number;
        chargePending: number;
        dispensePending: number;
        followUp: number;
        exceptions: number;
      };
    },
  };
}
