import { describe, expect, it, vi } from "vitest";
import { InMemoryTodayTaskBoardProvider } from "./adapters/today-board/in-memory-today-task-board.js";
import { PostgresTodayTaskBoardAuditRepository } from "./database/today-task-board-audit-repository.js";
import { PostgresTodayTaskProjectionRepository } from "./database/today-task-projection-repository.js";
import { resolveTodayBoardRuntime } from "./today-board-runtime.js";

describe("resolveTodayBoardRuntime", () => {
  it("stays unconfigured without a database", () => {
    expect(resolveTodayBoardRuntime({})).toBeUndefined();
  });

  it("wires the durable projection, assembler and audit repository together", () => {
    const runtime = resolveTodayBoardRuntime({
      database: { query: vi.fn() },
    });
    expect(runtime?.todayTaskBoardProvider).toBeInstanceOf(
      InMemoryTodayTaskBoardProvider,
    );
    expect(runtime?.todayTaskBoardAuditRepository).toBeInstanceOf(
      PostgresTodayTaskBoardAuditRepository,
    );
    expect(runtime?.todayTaskProjectionRepository).toBeInstanceOf(
      PostgresTodayTaskProjectionRepository,
    );
  });
});
