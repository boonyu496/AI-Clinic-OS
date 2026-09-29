import type { RequestContext } from "../domain/patient.js";
import type {
  TodayTaskBoard,
  TodayTaskBoardQuery,
  TodayTaskRef,
} from "../domain/today-task-board.js";

export interface TodayTaskProjectionRepository {
  listOpen(
    context: RequestContext,
    businessDate: string,
  ): Promise<TodayTaskRef[]>;
  upsert(task: TodayTaskRef): Promise<TodayTaskRef>;
}

export interface TodayBoardReconciliationGateway {
  getReconciliationSummary(
    context: RequestContext,
    businessDate: string,
  ): Promise<{
    varianceMinor: number;
    postedChargeCount: number;
    netCashDrawerMinor: number;
  }>;
}

export interface TodayTaskBoardProvider {
  listBoard(
    context: RequestContext,
    query: TodayTaskBoardQuery,
  ): Promise<TodayTaskBoard>;
}
