import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import type { FastifyServerOptions } from "fastify";
import { buildApp } from "../app.js";
import { OPERATIONAL_LOG_REDACTION_PATHS } from "../domain/sensitive-log-redaction.js";
import { emitOperationalLog } from "./operational-logger.js";
import { createRedactingLoggerOptions } from "./redacting-logger-options.js";

function createLogCapture() {
  const stream = new PassThrough();
  let output = "";
  stream.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  return {
    logger: {
      level: "info",
      stream,
      redact: createRedactingLoggerOptions().redact,
    } as unknown as FastifyServerOptions["logger"],
    raw: () => output,
  };
}

describe("operational logger", () => {
  it("treats logger failure as best-effort", () => {
    const failingLogger = {
      debug: () => {
        throw new Error("logger unavailable");
      },
      info: () => {
        throw new Error("logger unavailable");
      },
      warn: () => {
        throw new Error("logger unavailable");
      },
      error: () => {
        throw new Error("logger unavailable");
      },
    };
    expect(() =>
      emitOperationalLog(failingLogger, "info", "http.request.completed", {
        correlation_id: "trace-best-effort",
      }),
    ).not.toThrow();
  });

  it("exports redaction paths used by the production logger", () => {
    expect(createRedactingLoggerOptions().redact).toEqual({
      paths: [...OPERATIONAL_LOG_REDACTION_PATHS],
      censor: "[REDACTED]",
    });
  });

  it("does not write authorization or cookie values to ordinary logs", async () => {
    const capture = createLogCapture();
    const app = buildApp({ logger: capture.logger });
    const response = await app.inject({
      method: "GET",
      url: "/health/live",
      headers: {
        "x-correlation-id": "trace-lifecycle-synthetic",
        authorization: "Bearer do-not-log-this-token",
        cookie: "session=do-not-log-this-cookie",
      },
    });
    await app.close();
    expect(response.statusCode).toBe(200);
    expect(capture.raw()).not.toContain("do-not-log-this-token");
    expect(capture.raw()).not.toContain("do-not-log-this-cookie");
  });
});
