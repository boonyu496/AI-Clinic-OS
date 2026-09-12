import {
  assembleTodayBoard,
  businessDateInClinicTimezone,
  type TodayTaskBoard,
  type TodayTaskBoardQuery,
  type TodayTaskRef,
} from "../../domain/today-task-board.js";
import type { RequestContext } from "../../domain/patient.js";
import type {
  TodayTaskBoardProvider,
  TodayTaskProjectionRepository,
} from "../../ports/today-task-board-provider.js";

export type ExtraTodayBoardTasks = (
  context: RequestContext,
  businessDate: string,
) => Promise<TodayTaskRef[]>;

export class InMemoryTodayTaskProjectionRepository implements TodayTaskProjectionRepository {
  private readonly tasks = new Map<string, TodayTaskRef>();

  seed(task: TodayTaskRef): void {
    this.tasks.set(this.key(task), task);
  }

  async upsert(task: TodayTaskRef): Promise<TodayTaskRef> {
    this.tasks.set(this.key(task), task);
    return task;
  }

  async listOpen(
    context: RequestContext,
    businessDate: string,
  ): Promise<TodayTaskRef[]> {
    return [...this.tasks.values()].filter(
      (task) =>
        task.status === "OPEN" &&
        task.tenantId === context.tenantId &&
        task.clinicId === context.clinicId &&
        task.businessDate === businessDate,
    );
  }

  private key(task: TodayTaskRef): string {
    return `${task.tenantId}:${task.clinicId}:${task.sourceKind}:${task.sourceId}`;
  }
}

export class InMemoryTodayTaskBoardProvider implements TodayTaskBoardProvider {
  constructor(
    private readonly repository: TodayTaskProjectionRepository,
    private readonly now: () => Date = () => new Date(),
    private readonly extraOpenTasks?: ExtraTodayBoardTasks,
  ) {}

  async listBoard(
    context: RequestContext,
    query: TodayTaskBoardQuery,
  ): Promise<TodayTaskBoard> {
    const businessDate =
      query.businessDate ?? businessDateInClinicTimezone(this.now());
    const projected = await this.repository.listOpen(context, businessDate);
    let overlay: TodayTaskRef[] = [];
    if (this.extraOpenTasks) {
      try {
        overlay = await this.extraOpenTasks(context, businessDate);
      } catch {
        overlay = [];
      }
    }
    return assembleTodayBoard({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      businessDate,
      tasks: [...projected, ...overlay],
    });
  }
}
