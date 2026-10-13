import type { FastifyInstance, FastifyRequest } from "fastify";
import { createHash } from "node:crypto";
import {
  authorizationActionIds,
  authorizationActionDefinition,
} from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { StaffRosterViewReader } from "../ports/staff-roster-view-reader.js";
import type { WorkspaceCapabilityScopeReader } from "../ports/workspace-capability-scope-reader.js";
import type { ProviderSecretCustody } from "../ports/provider-secret-custody.js";
import type { ScribeConsentMaterialStore } from "../ports/clinical-scribe-consent-material.js";
import { z } from "zod";
import {
  confirmClinicalDrugErpMappingSchema,
  publicClinicalDrugErpMapping,
  type ConfirmClinicalDrugErpMappingInput,
} from "../domain/clinical-drug-erp-mapping.js";
import type { DrugCatalogItem } from "../domain/drug-catalog.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { ClinicalDrugErpMappingRepository } from "../ports/clinical-drug-erp-mapping-repository.js";
import {
  createDrugManualSchema,
  confirmDrugImportRowSchema,
  saveIntakeDraftLineSchema,
  parseCsvRows,
  parseDrugCatalogMatrix,
  parseDrugCatalogOcrText,
  parseIntakeMatrix,
  parseIntakeOcrText,
  postIntakeSchema,
  suggestIntakeInventoryItems,
  updateShelfLocationSchema,
  type DrugCatalogImportDraftRow,
  type IntakeDraftLine,
  type IntakeLayoutDetectionResult,
  type IntakeTargetField,
} from "../domain/drug-intake-shelf.js";
import type {
  DrugCatalogWriter,
  DrugIntakeDraftStore,
} from "../ports/drug-catalog-writer.js";
import type { ErpNextPurchaseReceiptWriter } from "../ports/erpnext-item-intake-writer.js";
import {
  ErpNextInventoryReadError,
  type ErpNextInventoryReader,
} from "../ports/erpnext-inventory-reader.js";
import { assessClinicalDrugUnitBasis } from "../domain/clinical-drug-unit-basis.js";

export interface ClinicAdminRouteOptions {
  clinicProfileReadPort?: ClinicProfileReadPort;
  staffRosterViewReader?: StaffRosterViewReader;
  workspaceCapabilityScopeReader?: WorkspaceCapabilityScopeReader;
  providerSecretCustody?: ProviderSecretCustody;
  scribeConsentMaterialStore?: ScribeConsentMaterialStore;
  providerSecretWrappingKeyHex?: string;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  drugCatalogReader?: DrugCatalogReader;
  clinicalDrugErpMappingRepository?: ClinicalDrugErpMappingRepository;
  drugCatalogWriter?: DrugCatalogWriter;
  drugIntakeDraftStore?: DrugIntakeDraftStore;
  drugImportErpWriter?: ErpNextPurchaseReceiptWriter;
  erpNextInventoryReader?: ErpNextInventoryReader;
  now?: () => Date;
}

async function readClinicalUnitBasis(
  options: ClinicAdminRouteOptions,
  context: ResourceScope,
  correlationId: string,
  catalogItem: DrugCatalogItem,
  erpItemCode: string,
  expected?: Pick<
    ConfirmClinicalDrugErpMappingInput,
    "baseStockUnit" | "unitConversionVersion" | "dispensingUnit"
  >,
) {
  const reader = requireConfigured(
    options.erpNextInventoryReader,
    "DRUG_ERP_UNIT_READER_UNCONFIGURED",
    "ERP单位依据读取尚未配置，映射未保存。",
  );
  let snapshot;
  try {
    snapshot = await reader.readBatchInventory({
      scope: context,
      erpItemCode,
      correlationId,
    });
  } catch (error) {
    throw new AppError(
      error instanceof ErpNextInventoryReadError && !error.retryable
        ? 502
        : 503,
      "DRUG_ERP_UNIT_BASIS_UNAVAILABLE",
      "ERP单位依据无法核实，映射未保存。",
      false,
    );
  }
  const basis = assessClinicalDrugUnitBasis({
    scope: context,
    catalogItem,
    erpItemCode,
    snapshot,
    evaluatedAt: (options.now?.() ?? new Date()).toISOString(),
    ...(expected
      ? {
          expectedBaseStockUnit: expected.baseStockUnit,
          expectedVersion: expected.unitConversionVersion,
          expectedDispensingUnit: expected.dispensingUnit,
        }
      : {}),
  });
  if (!basis.allowed)
    throw new AppError(
      409,
      basis.code,
      "ERP单位版本、库存单位或临床单位依据不一致，映射未保存。",
      false,
    );
  return basis;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const customMappingSchema = z
  .partialRecord(
    z.enum([
      "drugName",
      "specification",
      "uom",
      "batchId",
      "expiryDate",
      "quantity",
      "unitPrice",
      "shelfLocation",
      "erpItemCode",
      "manufacturer",
    ]),
    z.number().int().min(-1).max(255),
  )
  .optional();

const importMatrixSchema = z
  .array(z.array(z.string().max(8192)).max(128))
  .max(1001);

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

function requireAllowed(
  authorizationService: AuthorizationService,
  principal: AuthenticatedPrincipal,
  action: AuthorizationAction,
  resourceScope: ResourceScope,
): void {
  const decision = authorizationService.authorize({
    principal,
    action,
    resourceScope,
  });

  if (decision.outcome === "DENY") {
    throw new AppError(
      403,
      "CLINIC_ADMIN_ACCESS_FORBIDDEN",
      "无权查看当前诊所的管理信息。",
      false,
    );
  }
}

async function resolveAuthorizedActor(
  request: FastifyRequest,
  options: ClinicAdminRouteOptions,
  action: AuthorizationAction,
): Promise<{
  context: ResourceScope;
  principal: AuthenticatedPrincipal;
  auditRole: string;
}> {
  const context = requestContext(request);
  const principalResolver = requireConfigured(
    options.principalResolver,
    "CLINIC_ADMIN_IDENTITY_UNCONFIGURED",
    "诊所管理身份校验尚未配置，系统不会访问管理信息来源。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "CLINIC_ADMIN_AUTHORIZATION_UNCONFIGURED",
    "诊所管理授权服务尚未配置，系统不会访问管理信息来源。",
  );
  const principal = await principalResolver.resolve(request);
  requireAllowed(authorizationService, principal, action, context);
  const allowed = authorizationActionDefinition(action).allowedRoles;
  const auditRole =
    principal.roleAssignments.find(
      (assignment) =>
        assignment.active &&
        assignment.tenantId === context.tenantId &&
        assignment.clinicId === context.clinicId &&
        allowed.includes(assignment.role),
    )?.role ?? "UNKNOWN";
  return { context, principal, auditRole };
}

const consentMaterialBodySchema = z
  .object({
    version: z.string().min(1).max(96),
    displayText: z.string().min(20).max(4000),
    clinicDoctorConfirmed: z.literal(true),
  })
  .strict();

async function rejectClinicProviderSecretWrite(
  request: FastifyRequest,
  options: ClinicAdminRouteOptions,
): Promise<never> {
  requireConfigured(
    options.principalResolver,
    "CLINIC_ADMIN_IDENTITY_UNCONFIGURED",
    "诊所管理身份校验尚未配置，系统不会访问管理信息来源。",
  );
  await options.principalResolver?.resolve(request);
  throw new AppError(
    403,
    "PROVIDER_SECRET_CLINIC_WRITE_FORBIDDEN",
    "诊所管理员不能配置供应商密钥。请使用平台管理员工作台。",
    false,
  );
}

async function readCapabilityStatus(
  request: FastifyRequest,
  options: ClinicAdminRouteOptions,
) {
  const context = await resolveAuthorizedContext(
    request,
    options,
    authorizationActionIds.PROVIDER_CAPABILITY_STATUS_READ,
  );
  const custody = requireConfigured(
    options.providerSecretCustody,
    "PROVIDER_SECRET_CUSTODY_UNCONFIGURED",
    "转写密钥代管尚未配置。",
  );
  const secrets = await custody.getStatus(context);
  const material = options.scribeConsentMaterialStore
    ? await options.scribeConsentMaterialStore.getApprovedMaterial(context)
    : undefined;
  return {
    data: {
      asrConfigured: secrets.asrConfigured,
      llmConfigured: secrets.llmConfigured,
      asr: secrets.asr,
      llm: secrets.llm,
      consentApproved: Boolean(material),
      processingRegion: "CN",
      runtimeLocked: !(secrets.asrConfigured && material),
    },
    correlationId: request.id,
  };
}

async function resolveAuthorizedContext(
  request: FastifyRequest,
  options: ClinicAdminRouteOptions,
  action: AuthorizationAction,
): Promise<ResourceScope> {
  const { context } = await resolveAuthorizedActor(request, options, action);
  return context;
}

export function registerClinicAdminRoutes(
  app: FastifyInstance,
  options: ClinicAdminRouteOptions,
): void {
  app.get("/v1/clinic-admin/profile", async (request) => {
    const context = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.CLINIC_PROFILE_READ,
    );
    const reader = requireConfigured(
      options.clinicProfileReadPort,
      "CLINIC_PROFILE_READER_UNCONFIGURED",
      "诊所资料读取来源尚未配置。",
    );
    const profile = await reader.read(context);
    return { data: { profile }, correlationId: request.id };
  });

  app.get("/v1/clinic-admin/staff", async (request) => {
    const context = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.CLINIC_STAFF_ROSTER_READ,
    );
    const reader = requireConfigured(
      options.staffRosterViewReader,
      "STAFF_ROSTER_READER_UNCONFIGURED",
      "工作人员名单读取来源尚未配置。",
    );
    const staff = await reader.read(context);
    return { data: { staff }, correlationId: request.id };
  });

  app.get("/v1/clinic-admin/capability-scope", async (request) => {
    const context = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.CLINIC_WORKSPACE_CAPABILITY_SCOPE_READ,
    );
    const reader = requireConfigured(
      options.workspaceCapabilityScopeReader,
      "WORKSPACE_CAPABILITY_SCOPE_READER_UNCONFIGURED",
      "工作台能力范围读取来源尚未配置。",
    );
    const capabilityScope = await reader.read(context);
    return { data: { capabilityScope }, correlationId: request.id };
  });

  app.get("/v1/clinic-admin/scribe-runtime", async (request) => {
    return readCapabilityStatus(request, options);
  });

  app.get("/v1/clinic-admin/provider-capability-status", async (request) => {
    return readCapabilityStatus(request, options);
  });

  app.post("/v1/clinic-admin/provider-secrets", async (request) => {
    await rejectClinicProviderSecretWrite(request, options);
  });

  app.post("/v1/clinic-admin/scribe-consent-material", async (request) => {
    const { context, principal } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.SCRIBE_CONSENT_MATERIAL_REGISTER,
    );
    const body = consentMaterialBodySchema.parse(request.body);
    const store = requireConfigured(
      options.scribeConsentMaterialStore,
      "SCRIBE_CONSENT_MATERIAL_UNCONFIGURED",
      "录音告知文本仓储尚未配置。",
    );
    const material = await store.register({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      version: body.version,
      displayText: body.displayText,
      actorId: principal.id,
      correlationId: request.id,
      at: (options.now ?? (() => new Date()))(),
    });
    return {
      data: {
        version: material.version,
        contentSha256: material.contentSha256,
        syntheticTestOnly: material.syntheticTestOnly,
      },
      correlationId: request.id,
    };
  });

  app.get("/v1/clinic-admin/drug-erp-mappings", async (request) => {
    const { context } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.CLINIC_ADMIN_WORKSPACE_READ,
    );
    const repository = requireConfigured(
      options.clinicalDrugErpMappingRepository,
      "DRUG_ERP_MAPPING_UNCONFIGURED",
      "临床药品与 ERP 商品映射尚未配置。",
    );
    const mappings = await repository.listForClinic(context);
    return {
      data: {
        mappings: mappings.map(publicClinicalDrugErpMapping),
      },
      correlationId: request.id,
    };
  });

  app.put("/v1/clinic-admin/drug-erp-mappings", async (request) => {
    const { context, principal } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.CLINICAL_DRUG_ERP_MAPPING_WRITE,
    );
    const body = confirmClinicalDrugErpMappingSchema.parse(request.body ?? {});
    const catalogReader = requireConfigured(
      options.drugCatalogReader,
      "DRUG_CATALOG_UNCONFIGURED",
      "药品目录读取服务尚未配置，不能确认映射。",
    );
    const repository = requireConfigured(
      options.clinicalDrugErpMappingRepository,
      "DRUG_ERP_MAPPING_UNCONFIGURED",
      "临床药品与 ERP 商品映射尚未配置。",
    );
    const catalogItem = await catalogReader.findById(
      context,
      body.catalogItemId,
    );
    if (!catalogItem || catalogItem.status !== "ACTIVE") {
      throw new AppError(
        409,
        "DRUG_NOT_FOUND",
        "当前诊所目录中没有该启用药品，不能确认映射。",
        false,
      );
    }
    await readClinicalUnitBasis(
      options,
      context,
      request.id,
      catalogItem,
      body.erpItemCode,
      body,
    );
    try {
      const mapping = await repository.confirm({
        ...body,
        scope: context,
        actorId: principal.id,
        actorRole: "CLINIC_ADMIN",
        correlationId: request.id,
        now: options.now?.() ?? new Date(),
      });
      return {
        data: { mapping: publicClinicalDrugErpMapping(mapping) },
        correlationId: request.id,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "DRUG_ERP_MAPPING_AUDIT_FAILED",
        "药品映射审计写入失败，映射未保存。",
        true,
      );
    }
  });

  app.get("/v1/clinic-admin/drug-erp-mappings/unit-basis", async (request) => {
    const { context } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.CLINICAL_DRUG_ERP_MAPPING_WRITE,
    );
    const query = confirmClinicalDrugErpMappingSchema
      .pick({ catalogItemId: true, erpItemCode: true })
      .parse(request.query);
    const catalogReader = requireConfigured(
      options.drugCatalogReader,
      "DRUG_CATALOG_UNCONFIGURED",
      "药品目录读取尚未配置。",
    );
    const item = await catalogReader.findById(context, query.catalogItemId);
    if (!item || item.status !== "ACTIVE")
      throw new AppError(
        409,
        "DRUG_NOT_FOUND",
        "当前诊所目录中没有该启用药品。",
        false,
      );
    const basis = await readClinicalUnitBasis(
      options,
      context,
      request.id,
      item,
      query.erpItemCode,
    );
    return {
      data: {
        erpItemCode: query.erpItemCode,
        baseStockUnit: basis.baseStockUnit,
        dispensingUnit: basis.dispensingUnit,
        unitConversionVersion: basis.unitConversionVersion,
        sourceUnit: basis.sourceUnit,
        factorToBase: basis.factorToBase,
        confirmationRequired: true,
      },
      correlationId: request.id,
    };
  });

  app.post(
    "/v1/clinic-admin/drug-erp-mappings/:mappingId/deactivate",
    async (request) => {
      const { context, principal } = await resolveAuthorizedActor(
        request,
        options,
        authorizationActionIds.CLINICAL_DRUG_ERP_MAPPING_WRITE,
      );
      const mappingId = z
        .string()
        .uuid()
        .parse((request.params as { mappingId?: unknown }).mappingId);
      const repository = requireConfigured(
        options.clinicalDrugErpMappingRepository,
        "DRUG_ERP_MAPPING_UNCONFIGURED",
        "临床药品与 ERP 商品映射尚未配置。",
      );
      try {
        const mapping = await repository.deactivate({
          scope: context,
          mappingId,
          actorId: principal.id,
          actorRole: "CLINIC_ADMIN",
          correlationId: request.id,
          now: options.now?.() ?? new Date(),
        });
        return {
          data: { mapping: publicClinicalDrugErpMapping(mapping) },
          correlationId: request.id,
        };
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(
          503,
          "DRUG_ERP_MAPPING_AUDIT_FAILED",
          "药品映射审计写入失败，映射未停用。",
          true,
        );
      }
    },
  );

  app.post("/v1/clinic-admin/drugs", async (request) => {
    const { context, principal, auditRole } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.DRUG_CATALOG_WRITE,
    );
    const writer = requireConfigured(
      options.drugCatalogWriter,
      "DRUG_CATALOG_WRITER_UNCONFIGURED",
      "药品资料写入服务尚未配置。",
    );
    const body = createDrugManualSchema.parse(request.body);
    const drug = await writer.createDrug(
      context,
      body,
      {
        id: principal.id,
        role: auditRole,
      },
      request.id,
    );
    return { data: { drug }, correlationId: request.id };
  });

  app.post("/v1/clinic-admin/drugs/import-draft", async (request) => {
    const { context } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.DRUG_CATALOG_WRITE,
    );
    const schema = z
      .object({
        type: z.enum(["SPREADSHEET", "OCR_IMAGE"]),
        content: z.string().max(512_000).optional(),
        matrix: importMatrixSchema.optional(),
        customMapping: customMappingSchema,
      })
      .refine(
        (data) =>
          (data.content && data.content.trim().length > 0) ||
          (data.matrix && data.matrix.length > 0),
        {
          message: "导入内容不能为空",
        },
      );
    const body = schema.parse(request.body);
    let rows: DrugCatalogImportDraftRow[] = [];
    let layout: IntakeLayoutDetectionResult | undefined;

    const writer = options.drugCatalogWriter;
    const existingLocations = writer?.getExistingShelfLocationsMap
      ? await writer.getExistingShelfLocationsMap(context)
      : new Map<string, string>();

    if (body.type === "SPREADSHEET") {
      const matrix = importMatrixSchema.parse(
        body.matrix && body.matrix.length > 0
          ? body.matrix
          : parseCsvRows(body.content || ""),
      );
      const res = parseDrugCatalogMatrix(
        matrix,
        body.customMapping as
          Partial<Record<IntakeTargetField, number>> | undefined,
        existingLocations,
      );
      rows = res.rows;
      layout = res.layout;
    } else {
      rows = parseDrugCatalogOcrText(body.content || "", existingLocations);
    }

    const validCount = rows.filter((r) => r.status === "VALID").length;
    return {
      data: {
        rows,
        totalCount: rows.length,
        validCount,
        layout: layout
          ? {
              headerRowIndex: layout.headerRowIndex,
              headers: layout.headers,
              fieldIndices: layout.fieldIndices,
              ignoredColumns: layout.ignoredColumns,
            }
          : undefined,
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/clinic-admin/drugs/import-confirm", async (request) => {
    const { context, principal, auditRole } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.DRUG_CATALOG_WRITE,
    );
    const writer = requireConfigured(
      options.drugCatalogWriter,
      "DRUG_CATALOG_WRITER_UNCONFIGURED",
      "药品资料写入服务尚未配置。",
    );
    const schema = z.object({
      rows: z
        .array(confirmDrugImportRowSchema)
        .min(1, "至少包含一行导入条目")
        .max(1000),
      humanConfirmed: z.literal(true),
    });
    const body = schema.parse(request.body);
    const result = await writer.batchCreateDrugs(
      context,
      body.rows as DrugCatalogImportDraftRow[],
      {
        id: principal.id,
        role: auditRole,
      },
      request.id,
    );
    return { data: result, correlationId: request.id };
  });

  app.put("/v1/clinic-admin/drugs/:drugId/shelf-location", async (request) => {
    const { context, principal, auditRole } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.DRUG_SHELF_LOCATION_WRITE,
    );
    const writer = requireConfigured(
      options.drugCatalogWriter,
      "DRUG_CATALOG_WRITER_UNCONFIGURED",
      "药品资料写入服务尚未配置。",
    );
    const drugId = z
      .string()
      .uuid()
      .parse((request.params as { drugId?: unknown }).drugId);
    const body = updateShelfLocationSchema.parse(request.body);
    const record = await writer.setShelfLocation(
      context,
      drugId,
      body.shelfLocation,
      body.notes,
      {
        id: principal.id,
        role: auditRole,
      },
      request.id,
    );
    return { data: { record }, correlationId: request.id };
  });

  app.post("/v1/clinic-admin/inventory/intake-parse-draft", async (request) => {
    const { context } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.DRUG_INTAKE_READ,
    );
    const reader = requireConfigured(
      options.drugCatalogReader,
      "DRUG_CATALOG_READER_UNCONFIGURED",
      "药品目录读取服务尚未配置。",
    );
    const schema = z
      .object({
        type: z.enum(["SPREADSHEET", "OCR_IMAGE"]),
        content: z.string().max(512_000).optional(),
        matrix: importMatrixSchema.optional(),
        customMapping: customMappingSchema,
      })
      .refine(
        (data) =>
          (data.content && data.content.trim().length > 0) ||
          (data.matrix && data.matrix.length > 0),
        {
          message: "导入内容不能为空",
        },
      );
    const body = schema.parse(request.body);
    const knownDrugs = await reader.search({ scope: context });

    const writer = options.drugCatalogWriter;
    const existingLocations = writer?.getExistingShelfLocationsMap
      ? await writer.getExistingShelfLocationsMap(context)
      : new Map<string, string>();

    let lines: IntakeDraftLine[] = [];
    let layout: IntakeLayoutDetectionResult | undefined;

    if (body.type === "SPREADSHEET") {
      const matrix = importMatrixSchema.parse(
        body.matrix && body.matrix.length > 0
          ? body.matrix
          : parseCsvRows(body.content || ""),
      );
      const res = parseIntakeMatrix(
        matrix,
        knownDrugs,
        body.customMapping as
          Partial<Record<IntakeTargetField, number>> | undefined,
        existingLocations,
      );
      lines = res.lines;
      layout = res.layout;
    } else {
      lines = parseIntakeOcrText(
        body.content || "",
        knownDrugs,
        existingLocations,
      );
    }

    let inventoryLookupWarning: string | undefined;
    if (body.type === "SPREADSHEET" && options.drugImportErpWriter) {
      try {
        const choices =
          await options.drugImportErpWriter.getImportOptions(context);
        lines = suggestIntakeInventoryItems(lines, choices.items);
      } catch {
        inventoryLookupWarning =
          "暂时无法查询已有库存药品；识别结果已保留，请恢复连接后重新匹配。";
      }
    }
    return {
      data: {
        lines,
        inventoryLookupWarning,
        totalCount: lines.length,
        matchedCount: lines.filter((l) => l.matchStatus === "MATCHED").length,
        layout: layout
          ? {
              headerRowIndex: layout.headerRowIndex,
              headers: layout.headers,
              fieldIndices: layout.fieldIndices,
              ignoredColumns: layout.ignoredColumns,
            }
          : undefined,
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/clinic-admin/inventory/intake-draft", async (request) => {
    const { context, principal, auditRole } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.DRUG_INTAKE_WRITE,
    );
    const store = requireConfigured(
      options.drugIntakeDraftStore,
      "DRUG_INTAKE_STORE_UNCONFIGURED",
      "进货管理仓储尚未配置。",
    );
    const schema = z.object({
      draftType: z.enum(["MANUAL", "SPREADSHEET", "OCR_IMAGE"]),
      warehouseCode: z.string().trim().max(140).optional(),
      supplierName: z.string().optional(),
      sourceFileName: z.string().max(256).optional(),
      sourceSheetName: z.string().max(256).optional(),
      sourceFileSha256: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
      lines: z
        .array(saveIntakeDraftLineSchema)
        .min(1, "至少包含一行进货条目")
        .max(1000),
      idempotencyKey: z.string().optional(),
    });
    const body = schema.parse(request.body);
    const warehouse =
      options.drugImportErpWriter?.getConfiguredWarehouseCode?.(context) ||
      body.warehouseCode;
    if (!warehouse)
      throw new AppError(
        503,
        "ERP_IMPORT_WAREHOUSE_UNCONFIGURED",
        "诊所收货仓库尚未设置，请联系系统维护人员。",
        false,
      );
    const sourceKey = body.sourceFileSha256
      ? `file-${body.sourceFileSha256}-${createHash("sha256")
          .update(body.sourceSheetName ?? "")
          .digest("hex")
          .slice(0, 12)}`
      : body.idempotencyKey;
    const draft = await store.createDraft(
      context,
      body.draftType,
      warehouse,
      body.lines as IntakeDraftLine[],
      {
        id: principal.id,
        role: auditRole,
      },
      request.id,
      sourceKey,
      body.supplierName,
      body.sourceFileName,
      body.sourceFileSha256,
      body.sourceSheetName,
    );
    return { data: { draft }, correlationId: request.id };
  });

  app.put(
    "/v1/clinic-admin/inventory/intake-drafts/:draftId",
    async (request) => {
      const { context, principal, auditRole } = await resolveAuthorizedActor(
        request,
        options,
        authorizationActionIds.DRUG_INTAKE_WRITE,
      );
      const store = requireConfigured(
        options.drugIntakeDraftStore,
        "DRUG_INTAKE_STORE_UNCONFIGURED",
        "进货管理尚未配置。",
      );
      if (!store.updateDraft)
        throw new AppError(
          503,
          "INTAKE_DRAFT_EDIT_UNAVAILABLE",
          "草稿编辑暂时不可用。",
          false,
        );
      const body = z
        .object({
          expectedVersion: z.number().int().positive(),
          lines: z.array(saveIntakeDraftLineSchema).min(1).max(1000),
        })
        .parse(request.body);
      const id = z
        .string()
        .uuid()
        .parse((request.params as { draftId: unknown }).draftId);
      const draft = await store.updateDraft(
        context,
        id,
        body.expectedVersion,
        body.lines,
        {
          id: principal.id,
          role: auditRole,
        },
        request.id,
      );
      return { data: { draft }, correlationId: request.id };
    },
  );

  app.get("/v1/clinic-admin/inventory/intake-drafts", async (request) => {
    const { context } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.DRUG_INTAKE_READ,
    );
    const store = requireConfigured(
      options.drugIntakeDraftStore,
      "DRUG_INTAKE_STORE_UNCONFIGURED",
      "进货管理仓储尚未配置。",
    );
    const page = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(20),
        offset: z.coerce.number().int().min(0).max(1000000).default(0),
      })
      .parse(request.query);
    const drafts = await store.listDrafts(context, page.limit, page.offset);
    return { data: { drafts }, correlationId: request.id };
  });

  app.get(
    "/v1/clinic-admin/inventory/intake-drafts/:draftId",
    async (request) => {
      const { context } = await resolveAuthorizedActor(
        request,
        options,
        authorizationActionIds.DRUG_INTAKE_READ,
      );
      const store = requireConfigured(
        options.drugIntakeDraftStore,
        "DRUG_INTAKE_STORE_UNCONFIGURED",
        "进货管理仓储尚未配置。",
      );
      const draftId = z
        .string()
        .uuid()
        .parse((request.params as { draftId?: unknown }).draftId);
      const draft = await store.getDraft(context, draftId);
      if (!draft) {
        throw new AppError(404, "DRAFT_NOT_FOUND", "未找到该进货草稿。");
      }
      return { data: { draft }, correlationId: request.id };
    },
  );

  app.get("/v1/clinic-admin/inventory/intake-options", async (request) => {
    const { context } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.DRUG_INTAKE_WRITE,
    );
    const writer = requireConfigured(
      options.drugImportErpWriter,
      "ERP_INTAKE_WRITER_UNCONFIGURED",
      "收货连接尚未配置，可先保留草稿。请联系系统维护人员。",
    );
    return {
      data: await writer.getImportOptions(context),
      correlationId: request.id,
    };
  });
  app.post("/v1/clinic-admin/inventory/suppliers", async (request) => {
    const { context, principal, auditRole } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.DRUG_CATALOG_WRITE,
    );
    const body = z
      .object({
        name: z.string().trim().min(2).max(140),
        humanConfirmed: z.literal(true),
      })
      .parse(request.body);
    const store = requireConfigured(
      options.drugIntakeDraftStore,
      "DRUG_INTAKE_STORE_UNCONFIGURED",
      "进货管理尚未配置。",
    );
    if (!store.registerSupplier)
      throw new AppError(
        503,
        "SUPPLIER_REGISTRATION_UNAVAILABLE",
        "供货公司登记暂时不可用，请保留进货草稿。",
        false,
      );
    return {
      data: await store.registerSupplier(
        context,
        body.name,
        { id: principal.id, role: auditRole },
        request.id,
      ),
      correlationId: request.id,
    };
  });

  app.post("/v1/clinic-admin/inventory/intake-post", async (request) => {
    const { context, principal, auditRole } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.DRUG_INTAKE_WRITE,
    );
    const store = requireConfigured(
      options.drugIntakeDraftStore,
      "DRUG_INTAKE_STORE_UNCONFIGURED",
      "进货管理仓储尚未配置。",
    );
    const body = postIntakeSchema.parse(request.body);
    const receipt = await store.postDraft(
      context,
      body,
      {
        id: principal.id,
        role: auditRole,
      },
      request.id,
    );
    return { data: { receipt }, correlationId: request.id };
  });
}
