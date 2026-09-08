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

export interface TodayTaskBoardProvider {
  listBoard(
    context: RequestContext,
    query: TodayTaskBoardQuery,
  ): Promise<TodayTaskBoard>;
}
