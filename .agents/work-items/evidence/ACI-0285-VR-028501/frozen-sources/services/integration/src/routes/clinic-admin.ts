import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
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
} from "../domain/clinical-drug-erp-mapping.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { ClinicalDrugErpMappingRepository } from "../ports/clinical-drug-erp-mapping-repository.js";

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
): Promise<{ context: ResourceScope; principal: AuthenticatedPrincipal }> {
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
  return { context, principal };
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
}
