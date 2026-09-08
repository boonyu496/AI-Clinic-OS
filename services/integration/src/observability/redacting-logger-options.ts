import { OPERATIONAL_LOG_REDACTION_PATHS } from "../domain/sensitive-log-redaction.js";

export function createRedactingLoggerOptions(): {
  level: "info";
  redact: { paths: string[]; censor: string };
} {
  return {
    level: "info",
    redact: {
      paths: [...OPERATIONAL_LOG_REDACTION_PATHS],
      censor: "[REDACTED]",
    },
  };
}
