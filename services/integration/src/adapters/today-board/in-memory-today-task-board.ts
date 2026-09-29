import {
  assembleTodayBoard,
  businessDateInClinicTimezone,
  isVisibleOnTodayBoard,
  type TodayBoardReconciliationHealth,
  type TodayTaskBoard,
  type TodayTaskBoardQuery,
  type TodayTaskRef,
} from "../../domain/today-task-board.js";
import type { RequestContext } from "../../domain/patient.js";
import type {
  TodayBoardReconciliationGateway,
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
    return [...this.tasks.values()].filter((task) =>
      isVisibleOnTodayBoard(task, {
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        businessDate,
      }),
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
    private readonly reconciliationGateway?: TodayBoardReconciliationGateway,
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

    let reconciliationHealth:
      | Omit<TodayBoardReconciliationHealth, "unresolvedExceptionCount">
      | undefined;
    if (query.includeFinancialReconciliation !== false) {
      if (this.reconciliationGateway) {
        try {
          const summary =
            await this.reconciliationGateway.getReconciliationSummary(
              context,
              businessDate,
            );
          const isBalanced = summary.varianceMinor === 0;
          reconciliationHealth = {
            businessDate,
            status: isBalanced ? "BALANCED" : "IMBALANCED",
            isBalanced,
            varianceMinor: summary.varianceMinor,
            postedChargeCount: summary.postedChargeCount,
            netCashDrawerMinor: summary.netCashDrawerMinor,
          };
        } catch {
          reconciliationHealth = {
            businessDate,
            status: "UNAVAILABLE",
            isBalanced: false,
          };
        }
      } else {
        reconciliationHealth = {
          businessDate,
          status: "UNAVAILABLE",
          isBalanced: false,
        };
      }
    }

    return assembleTodayBoard({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      businessDate,
      tasks: [...projected, ...overlay],
      ...(reconciliationHealth ? { reconciliationHealth } : {}),
    });
  }
}
