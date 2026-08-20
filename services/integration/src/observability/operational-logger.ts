import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import type { FastifyBaseLogger } from "fastify";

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
  actor_id?: string;
  role?: string;
  encounter_ref_hash?: string;
  patient_ref_hash?: string;
  error_code?: string;
  blocking_count?: number;
  warning_count?: number;
  not_available_count?: number;
  resource_type?: string;
  operation?: string;
  http_status?: number;
  migration_id?: string;
}

export interface RequestTraceContext {
  correlationId: string;
  environment?: string;
  tenantId?: string;
  clinicId?: string;
  method: string;
  route: string;
}

const requestTraceStorage = new AsyncLocalStorage<RequestTraceContext>();

export function enterRequestTrace(context: RequestTraceContext): void {
  requestTraceStorage.enterWith(context);
}

export function currentRequestTrace(): RequestTraceContext | undefined {
  return requestTraceStorage.getStore();
}

type OperationalLogger = Pick<
  FastifyBaseLogger,
  "debug" | "info" | "warn" | "error"
>;

export function referenceHash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function requestScopeLogFields(input: {
  correlationId: string;
  method: string;
  route: string;
  tenantId?: string;
  clinicId?: string;
  actorId?: string;
  role?: string;
  encounterId?: string;
  patientId?: string;
}): OperationalLogFields {
  return {
    correlation_id: input.correlationId,
    request_id: input.correlationId,
    method: input.method,
    route: input.route,
    ...(input.tenantId ? { tenant_id: input.tenantId } : {}),
    ...(input.clinicId ? { clinic_id: input.clinicId } : {}),
    ...(input.actorId ? { actor_id: input.actorId } : {}),
    ...(input.role ? { role: input.role } : {}),
    ...(input.encounterId
      ? { encounter_ref_hash: referenceHash(input.encounterId) }
      : {}),
    ...(input.patientId
      ? { patient_ref_hash: referenceHash(input.patientId) }
      : {}),
  };
}

/**
 * Operational logging is intentionally best-effort. It never replaces the
 * required clinical/security audit write and cannot fail a clinical request.
 */
export function emitOperationalLog(
  logger: OperationalLogger,
  level: OperationalLogLevel,
  event: string,
  fields: OperationalLogFields = {},
): void {
  try {
    const trace = currentRequestTrace();
    logger[level](
      {
        timestamp: new Date().toISOString(),
        event,
        ...fields,
        ...(trace?.environment ? { environment: trace.environment } : {}),
      },
      event,
    );
  } catch {
    // Best-effort operational logging must not alter clinical request behavior.
  }
}

export type { OperationalLogger };
