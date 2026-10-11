import { createHash } from "node:crypto";
import { z } from "zod";
import { buildNhc2022Preview } from "../adapters/diagnosis-code-catalog/nhc-2022-preview.js";
import {
  evaluateAuthorization,
  type AuthenticatedPrincipal,
  type ResourceScope,
} from "../domain/authorization.js";
import {
  authorizationActionIds,
  type AuthorizationAction,
} from "../domain/authorization-actions.js";
import { hashCanonicalJson } from "../domain/canonical-json-hash.js";
import {
  catalogReviewSchema,
  validateSourceUseReceipt,
  type CatalogActor,
  type CatalogOperation,
} from "../domain/diagnosis-catalog-release.js";
import { requestContextSchema } from "../domain/patient.js";
import { rankDiagnosisCodeMatches } from "../domain/nhc-clinical-workbook.js";
import type {
  DiagnosisCatalogReleaseRepository,
  SourceUseReceiptProvider,
} from "../ports/diagnosis-catalog-release-repository.js";
import { AppError } from "../errors.js";

export class DiagnosisCatalogReleaseService {
  constructor(
    protected readonly repository: DiagnosisCatalogReleaseRepository,
    protected readonly sourceUse?: SourceUseReceiptProvider,
    protected readonly now = () => new Date(),
  ) {}

  protected actor(
    principal: AuthenticatedPrincipal,
    input: ResourceScope,
    correlationId: string,
    action: AuthorizationAction,
  ): CatalogActor {
    const scope = requestContextSchema.parse(input);
    if (
      evaluateAuthorization({ principal, action, resourceScope: scope })
        .outcome !== "ALLOW"
    )
      throw new AppError(
        403,
        "DIAGNOSIS_CATALOG_FORBIDDEN",
        "无权在此诊所操作诊断目录。",
      );
    const role = principal.roleAssignments.find(
      (a) =>
        a.active &&
        a.tenantId === scope.tenantId &&
        a.clinicId === scope.clinicId &&
        a.role === "DOCTOR",
    )
      ? "DOCTOR"
      : "CLINIC_ADMIN";
    return {
      id: principal.id,
      role,
      scope,
      correlationId: z.string().min(1).max(128).parse(correlationId),
    };
  }
  private operation(
    actor: CatalogActor,
    key: string,
    payload: unknown,
  ): CatalogOperation {
    z.string()
      .regex(/^[A-Za-z0-9._:-]{8,128}$/)
      .parse(key);
    return {
      ...actor,
      key,
      fingerprint: hashCanonicalJson({
        scope: actor.scope,
        actor: actor.id,
        payload,
      }),
    };
  }
  async stage(
    principal: AuthenticatedPrincipal,
    scope: ResourceScope,
    correlationId: string,
    key: string,
    raw: Buffer,
  ) {
    const actor = this.actor(
      principal,
      scope,
      correlationId,
      authorizationActionIds.DIAGNOSIS_CATALOG_STAGE,
    );
    if (raw.length > 16 * 1024 * 1024)
      throw new AppError(413, "DIAGNOSIS_SOURCE_TOO_LARGE", "目录文件过大。");
    const operation = this.operation(actor, key, {
      action: "STAGE",
      sourceSha256: createHash("sha256").update(raw).digest("hex"),
    });
    const prior = await this.repository.findOperation(operation);
    if (prior) return prior;
    let preview;
    try {
      preview = buildNhc2022Preview(raw);
    } catch {
      throw new AppError(
        422,
        "DIAGNOSIS_SOURCE_INVALID",
        "目录必须是已固定的2022汇总版原件。",
      );
    }
    return this.repository.stage(operation, preview);
  }
  async list(
    principal: AuthenticatedPrincipal,
    scope: ResourceScope,
    correlationId: string,
  ) {
    return this.repository.list(
      this.actor(
        principal,
        scope,
        correlationId,
        authorizationActionIds.DIAGNOSIS_CATALOG_READ,
      ),
    );
  }
  async preview(
    principal: AuthenticatedPrincipal,
    scope: ResourceScope,
    correlationId: string,
    id: string,
    query: string,
  ) {
    const actor = this.actor(
      principal,
      scope,
      correlationId,
      authorizationActionIds.DIAGNOSIS_CATALOG_READ,
    );
    z.uuid().parse(id);
    z.string().trim().min(1).max(100).parse(query);
    const data = await this.repository.read(actor, id);
    // Raw codes are returned unchanged; normalization is only a review search key.
    const sourceRows = new Map(
      data.preview.entries.map((row) => [row.sourceRow, row]),
    );
    const matches = rankDiagnosisCodeMatches(
      data.preview.entries.map((row) => ({
        code: row.mainCode,
        display: row.display,
        sourceRow: row.sourceRow,
      })),
      query,
      50,
    ).map((item) => sourceRows.get(item.sourceRow!)!);
    return {
      release: data.release,
      entries: matches,
      usableForFormalDiagnosis: false as const,
      currentness: data.preview.currentness,
      licenseStatus: data.preview.licenseStatus,
    };
  }
  async review(
    principal: AuthenticatedPrincipal,
    scope: ResourceScope,
    correlationId: string,
    key: string,
    id: string,
    input: unknown,
  ) {
    const actor = this.actor(
      principal,
      scope,
      correlationId,
      authorizationActionIds.DIAGNOSIS_CATALOG_REVIEW,
    );
    z.uuid().parse(id);
    const review = catalogReviewSchema.parse(input);
    const operation = this.operation(actor, key, {
      action: "REVIEW",
      id,
      ...review,
    });
    const prior = await this.repository.findOperation(operation);
    if (prior) return prior;
    const { preview } = await this.repository.read(actor, id);
    let receipt = null;
    if (review.decision === "APPROVE") {
      const provided = await this.sourceUse?.read(
        scope,
        preview.source.sourceSha256,
      );
      receipt = validateSourceUseReceipt(provided, scope, preview, this.now());
      if (!receipt)
        throw new AppError(
          409,
          "DIAGNOSIS_SOURCE_USE_REQUIRED",
          "请先补齐本诊所、此目录版本的有效使用依据。",
        );
    }
    return this.repository.review(operation, id, review, receipt);
  }
}
