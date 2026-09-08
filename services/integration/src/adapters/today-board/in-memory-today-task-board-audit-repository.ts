import type {
  TodayTaskBoardAuditInput,
  TodayTaskBoardAuditRepository,
} from "../../ports/today-task-board-audit-repository.js";

export class InMemoryTodayTaskBoardAuditRepository implements TodayTaskBoardAuditRepository {
  readonly records: TodayTaskBoardAuditInput[] = [];

  async append(input: TodayTaskBoardAuditInput): Promise<void> {
    this.records.push({ ...input });
  }
}

export class FailingTodayTaskBoardAuditRepository implements TodayTaskBoardAuditRepository {
  async append(): Promise<void> {
    throw new Error("today board audit unavailable");
  }
}
