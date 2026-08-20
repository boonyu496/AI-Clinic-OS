import { describe, expect, it, vi } from "vitest";
import { AppError } from "../errors.js";
import {
  PostgresSqlDatabase
} from "./encounter-note-repository.js";
import { enterRequestTrace } from "../observability/operational-logger.js";

function logger() {
  return {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

describe("PostgresSqlDatabase failure semantics", () => {
  it("maps a query failure to DATABASE_UNAVAILABLE and emits one correlated event", async () => {
    const log = logger();
    const pool = {
      query: vi.fn().mockRejectedValue(new Error("synthetic database unavailable")),
      connect: vi.fn(),
    } as never;
    const database = new PostgresSqlDatabase(pool, log);
    enterRequestTrace({
      correlationId: "db-failure-test",
      method: "GET",
      route: "/v1/encounters/:encounterId/prescription-draft",
      environment: "test",
      tenantId: "tenant-test",
      clinicId: "clinic-test",
    });

    await expect(database.query("SELECT 1", [])).rejects.toMatchObject({
      statusCode: 503,
      code: "DATABASE_UNAVAILABLE",
      retryable: true,
    });

    expect(log.error).toHaveBeenCalledTimes(1);
    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "database.operation.failed",
        correlation_id: "db-failure-test",
        operation: "query",
        error_code: "DATABASE_UNAVAILABLE",
      }),
      "database.operation.failed",
    );
  });

  it("does not leak the underlying database error text", async () => {
    const log = logger();
    const secret = "TEST_DATABASE_SECRET";
    const pool = {
      query: vi.fn().mockRejectedValue(new Error(`${secret} password`)),
      connect: vi.fn(),
    } as never;
    const database = new PostgresSqlDatabase(pool, log);

    const result = database.query("SELECT 1", []).catch((error: unknown) => error);
    const error = await result;
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "DATABASE_UNAVAILABLE", statusCode: 503 });
    expect(String(error)).not.toContain(secret);
    expect(JSON.stringify(error)).not.toContain(secret);
  });
});



