import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  buildFefoBatchReadModel,
  inventoryUnitRoles,
  positiveInventoryDecimalStringSchema,
} from "../domain/inventory-batch-read-model.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import {
  ErpNextInventoryReadError,
  type ErpNextInventoryReader,
} from "../ports/erpnext-inventory-reader.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface InventoryBatchRouteOptions {
  erpNextInventoryReader?: ErpNextInventoryReader;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  clinicProfileReadPort?: ClinicProfileReadPort;
  now?: () => Date;
}

const itemCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/);
const querySchema = z.object({
  requestedQuantity: positiveInventoryDecimalStringSchema,
  requestedUnit: z.string().trim().min(1).max(64),
  unitRole: z.enum(inventoryUnitRoles).default("DISPENSE"),
});

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestScope(request: FastifyRequest): ResourceScope {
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
  if (!value) throw new AppError(503, code, message, false);
  return value;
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
      "INVENTORY_BATCH_ACCESS_FORBIDDEN",
      "无权读取当前诊所的批次库存。",
      false,
    );
  }
}

function clinicDate(now: Date, timeZone: string): string | undefined {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
        .formatToParts(now)
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value]),
    );
    if (!parts.year || !parts.month || !parts.day) return undefined;
    return `${parts.year}-${parts.month}-${parts.day}`;
  } catch {
    return undefined;
  }
}

function mapInventoryReadError(error: unknown): never {
  if (error instanceof ErpNextInventoryReadError) {
    if (error.code === "ERPNEXT_INVENTORY_INVALID_RESPONSE") {
      throw new AppError(
        502,
        error.code,
        "ERP 库存响应无效，无法生成 FEFO 读预览。",
        false,
      );
    }
    throw new AppError(
      503,
      error.code,
      "ERP 库存服务暂不可用。",
      error.retryable,
    );
  }
  throw new AppError(
    502,
    "ERPNEXT_INVENTORY_INVALID_RESPONSE",
    "ERP 库存响应无效，无法生成 FEFO 读预览。",
    false,
  );
}

export function registerInventoryBatchRoutes(
  app: FastifyInstance,
  options: InventoryBatchRouteOptions,
): void {
  app.get(
    "/v1/inventory/erp-items/:erpItemCode/fefo-preview",
    async (request) => {
      const scope = requestScope(request);
      const erpItemCode = itemCodeSchema.parse(
        (request.params as { erpItemCode?: unknown }).erpItemCode,
      );
      const query = querySchema.parse(request.query);
      const principalResolver = requireConfigured(
        options.principalResolver,
        "INVENTORY_BATCH_IDENTITY_UNCONFIGURED",
        "批次库存身份校验尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "INVENTORY_BATCH_AUTHORIZATION_UNCONFIGURED",
        "批次库存授权服务尚未配置。",
      );
      const reader = requireConfigured(
        options.erpNextInventoryReader,
        "ERPNEXT_INVENTORY_UNCONFIGURED",
        "ERP 批次库存读取尚未配置。",
      );
      const clinicProfileReadPort = requireConfigured(
        options.clinicProfileReadPort,
        "INVENTORY_CLINIC_TIMEZONE_UNCONFIGURED",
        "诊所时区尚未配置，不能判定批次效期。",
      );
      const principal = await principalResolver.resolve(request);
      requireAllowed(
        authorizationService,
        principal,
        authorizationActionIds.INVENTORY_STATUS_READ,
        scope,
      );

      const evaluatedAtDate = options.now?.() ?? new Date();
      const profile = await clinicProfileReadPort.read(scope);
      const timeZone = profile.profile?.timezone;
      const asOfDate = timeZone
        ? clinicDate(evaluatedAtDate, timeZone)
        : undefined;
      if (!asOfDate) {
        throw new AppError(
          503,
          "INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED",
          "诊所时区未建立，不能判定批次效期。",
          false,
        );
      }

      try {
        const snapshot = await reader.readBatchInventory({
          scope,
          erpItemCode,
          correlationId: request.id,
        });
        const readModel = buildFefoBatchReadModel({
          snapshot,
          role: query.unitRole,
          requestedQuantity: query.requestedQuantity,
          requestedUnit: query.requestedUnit,
          evaluatedAt: evaluatedAtDate.toISOString(),
          asOfDate,
        });
        return { data: { readModel }, correlationId: request.id };
      } catch (error) {
        return mapInventoryReadError(error);
      }
    },
  );
}
