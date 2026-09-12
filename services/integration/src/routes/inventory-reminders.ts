import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  assembleInventoryReminders,
  inventoryReminderAsOfDate,
  inventoryReminderCopy,
  type InventoryReminderBoard,
} from "../domain/inventory-reminders.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import {
  ErpNextInventoryReadError,
  type ErpNextInventoryReader,
} from "../ports/erpnext-inventory-reader.js";
import type { InventoryReminderAuditRepository } from "../ports/inventory-reminder-audit-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface InventoryReminderRouteOptions {
  erpNextInventoryReader?: ErpNextInventoryReader;
  inventoryReminderErpItemCodes?: readonly string[];
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  inventoryReminderAuditRepository?: InventoryReminderAuditRepository;
  now?: () => Date;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest): ResourceScope {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
}

function requireConfigured<T>(
  value: T | undefined,
  code: string,
  message: string,
): T {
  if (!value) {
    throw new AppError(503, code, message, false);
  }
  return value;
}

function actorRoleOf(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): string {
  return (
    principal.roleAssignments.find(
      (item) =>
        item.active &&
        item.tenantId === context.tenantId &&
        item.clinicId === context.clinicId,
    )?.role ?? "UNKNOWN"
  );
}

function requireAllowed(
  authorizationService: AuthorizationService,
  principal: AuthenticatedPrincipal,
  action: AuthorizationAction,
  resourceScope: ResourceScope,
): void {
  if (
    authorizationService.authorize({
      principal,
      action,
      resourceScope,
    }).outcome === "DENY"
  ) {
    throw new AppError(
      403,
      "INVENTORY_REMINDER_ACCESS_FORBIDDEN",
      actorRoleOf(principal, resourceScope) === "UNKNOWN"
        ? inventoryReminderCopy.aiCannotRead
        : inventoryReminderCopy.accessForbidden,
      false,
    );
  }
}

async function appendAuditOrThrow(
  audit: InventoryReminderAuditRepository,
  input: Parameters<InventoryReminderAuditRepository["append"]>[0],
): Promise<void> {
  try {
    await audit.append(input);
  } catch {
    throw new AppError(
      503,
      "INVENTORY_REMINDERS_AUDIT_FAILED",
      inventoryReminderCopy.auditFailed,
      true,
    );
  }
}

export function registerInventoryReminderRoutes(
  app: FastifyInstance,
  options: InventoryReminderRouteOptions,
): void {
  app.get("/v1/ops/inventory-reminders", async (request) => {
    const context = requestContext(request);
    const principalResolver = requireConfigured(
      options.principalResolver,
      "INVENTORY_REMINDERS_IDENTITY_UNCONFIGURED",
      "库存效期提醒身份校验尚未配置，系统不会返回提醒。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "INVENTORY_REMINDERS_AUTHORIZATION_UNCONFIGURED",
      "库存效期提醒授权服务尚未配置，系统不会返回提醒。",
    );
    const reader = requireConfigured(
      options.erpNextInventoryReader,
      "INVENTORY_REMINDERS_UNCONFIGURED",
      inventoryReminderCopy.unconfigured,
    );
    const audit = requireConfigured(
      options.inventoryReminderAuditRepository,
      "INVENTORY_REMINDERS_AUDIT_UNCONFIGURED",
      "库存效期提醒审计尚未配置，系统不会返回提醒。",
    );
    const principal = await principalResolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.INVENTORY_REMINDER_READ,
      context,
    );

    const asOfDate = inventoryReminderAsOfDate(options.now?.() ?? new Date());
    const itemCodes = [...(options.inventoryReminderErpItemCodes ?? [])];
    const base = {
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      actorId: principal.id,
      actorRole: actorRoleOf(principal, context),
      correlationId: request.id,
      action: "INVENTORY_REMINDER_READ" as const,
      asOfDate,
      operationId: `inventory-reminders:INVENTORY_REMINDER_READ:${request.id}`,
    };
    await appendAuditOrThrow(audit, { ...base, outcome: "ATTEMPTED" });
    try {
      const board = await collectReminders({
        reader,
        context,
        correlationId: request.id,
        asOfDate,
        itemCodes,
      });
      await appendAuditOrThrow(audit, { ...base, outcome: "SUCCEEDED" });
      return { data: { board }, correlationId: request.id };
    } catch (error) {
      const failureCode =
        error instanceof AppError ? error.code : "INTERNAL_ERROR";
      try {
        await audit.append({ ...base, outcome: "FAILED", failureCode });
      } catch {
        /* 失败审计本身不可用时仍返回原始业务错误 */
      }
      throw error;
    }
  });
}

async function collectReminders(input: {
  reader: ErpNextInventoryReader;
  context: ResourceScope;
  correlationId: string;
  asOfDate: string;
  itemCodes: readonly string[];
}): Promise<InventoryReminderBoard> {
  if (input.itemCodes.length === 0) {
    return assembleInventoryReminders({
      asOfDate: input.asOfDate,
      catalogStatus: "UNCONFIGURED_ITEM_LIST",
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      snapshots: [],
    });
  }

  const snapshots = [];
  for (const erpItemCode of input.itemCodes) {
    try {
      const snapshot = await input.reader.readBatchInventory({
        scope: input.context,
        erpItemCode,
        correlationId: input.correlationId,
      });
      if (
        snapshot.tenantId === input.context.tenantId &&
        snapshot.clinicId === input.context.clinicId &&
        snapshot.erpItemCode === erpItemCode
      ) {
        snapshots.push(snapshot);
      }
    } catch (error) {
      if (
        error instanceof ErpNextInventoryReadError ||
        error instanceof Error
      ) {
        continue;
      }
      throw error;
    }
  }

  return assembleInventoryReminders({
    asOfDate: input.asOfDate,
    catalogStatus: "CONFIGURED",
    tenantId: input.context.tenantId,
    clinicId: input.context.clinicId,
    snapshots,
  });
}
