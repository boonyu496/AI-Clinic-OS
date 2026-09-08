import { redactSensitiveText } from "../domain/sensitive-log-redaction.js";

export type OperationalLogLevel = "debug" | "info" | "warn" | "error";

export interface OperationalLogFields {
  service?: string;
  environment?: string;
  correlation_id?: string;
  request_id?: string;
  method?: string;
  route?: string;
  status_code?: number;
  duration_ms?: number;
  tenant_id?: string;
  clinic_id?: string;
  error_code?: string;
}

export interface OperationalLogger {
  debug: (fields: object, message?: string) => void;
  info: (fields: object, message?: string) => void;
  warn: (fields: object, message?: string) => void;
  error: (fields: object, message?: string) => void;
}

/**
 * Operational logging is best-effort. It never replaces a required audit write
 * and must not fail a clinical request.
 */
export function emitOperationalLog(
  logger: OperationalLogger,
  level: OperationalLogLevel,
  event: string,
  fields: OperationalLogFields = {},
): void {
  try {
    logger[level](
      {
        timestamp: new Date().toISOString(),
        event,
        ...fields,
      },
      event,
    );
  } catch {
    // Ignore logger failures.
  }
}

export function sanitizeUnexpectedError(error: unknown): {
  errorName: string;
  errorMessage: string;
} {
  const unexpected =
    error instanceof Error ? error : new Error("Unknown request error");
  return {
    errorName: unexpected.name,
    errorMessage: redactSensitiveText(unexpected.message),
  };
}
