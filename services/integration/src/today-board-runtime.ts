import {
  InMemoryTodayTaskBoardProvider,
  type ExtraTodayBoardTasks,
} from "./adapters/today-board/in-memory-today-task-board.js";
import { PostgresTodayTaskBoardAuditRepository } from "./database/today-task-board-audit-repository.js";
import { PostgresTodayTaskProjectionRepository } from "./database/today-task-projection-repository.js";
import type { SqlExecutor } from "./database/encounter-note-repository.js";
import type { TodayTaskBoardAuditRepository } from "./ports/today-task-board-audit-repository.js";
import type {
  TodayBoardReconciliationGateway,
  TodayTaskBoardProvider,
  TodayTaskProjectionRepository,
} from "./ports/today-task-board-provider.js";

export interface TodayBoardRuntime {
  todayTaskBoardProvider: TodayTaskBoardProvider;
  todayTaskBoardAuditRepository: TodayTaskBoardAuditRepository;
  todayTaskProjectionRepository: TodayTaskProjectionRepository;
}

export function resolveTodayBoardRuntime(input: {
  database?: SqlExecutor;
  now?: () => Date;
  extraOpenTasks?: ExtraTodayBoardTasks;
  reconciliationGateway?: TodayBoardReconciliationGateway;
}): TodayBoardRuntime | undefined {
  if (!input.database) return undefined;

  const todayTaskProjectionRepository =
    new PostgresTodayTaskProjectionRepository(input.database);
  return {
    todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(
      todayTaskProjectionRepository,
      input.now ?? (() => new Date()),
      input.extraOpenTasks,
      input.reconciliationGateway,
    ),
    todayTaskBoardAuditRepository: new PostgresTodayTaskBoardAuditRepository(
      input.database,
    ),
    todayTaskProjectionRepository,
  };
}
