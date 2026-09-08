import type { TodayTaskBoard } from "../../domain/today-task-board.js";
import { todayTaskBoardCopy } from "../../domain/today-task-board.js";
import { AppError } from "../../errors.js";
import type { TodayTaskBoardProvider } from "../../ports/today-task-board-provider.js";

const TODAY_BOARD_UNCONFIGURED = "TODAY_BOARD_UNCONFIGURED";

function unavailable(): never {
  throw new AppError(
    503,
    TODAY_BOARD_UNCONFIGURED,
    todayTaskBoardCopy.unconfigured,
    false,
  );
}

export class UnconfiguredTodayTaskBoardProvider implements TodayTaskBoardProvider {
  async listBoard(): Promise<TodayTaskBoard> {
    return unavailable();
  }
}
