import { z } from "zod";
import { DiagnosisCatalogReleaseService } from "./diagnosis-catalog-release-service.js";
import type {
  AuthenticatedPrincipal,
  ResourceScope,
} from "../domain/authorization.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import {
  assertDiagnosisSystemAllowed,
  NHC_ICD10_CLINICAL_SYSTEM,
  toClinicMedicalProfileView,
} from "../domain/clinic-medical-profile.js";
import {
  diagnosisCatalogSelectionSchema,
  validatePhysicianCatalogCosign,
  type DiagnosisCatalogSelection,
} from "../domain/diagnosis-catalog-admission.js";
import { validateSourceUseReceipt } from "../domain/diagnosis-catalog-release.js";
import { validateDiagnosisCatalogPreview } from "../domain/diagnosis-catalog-preview.js";
import { hashCanonicalJson } from "../domain/canonical-json-hash.js";
import { rankDiagnosisCodeMatches } from "../domain/nhc-clinical-workbook.js";
import type {
  DiagnosisCatalogReleaseRepository,
  SourceUseReceiptProvider,
  PhysicianCatalogCosignProvider,
} from "../ports/diagnosis-catalog-release-repository.js";
import type { ClinicMedicalProfileRepository } from "../ports/clinic-medical-profile-repository.js";
import { AppError } from "../errors.js";

export class DiagnosisCatalogFormalService extends DiagnosisCatalogReleaseService {
  constructor(
    repository: DiagnosisCatalogReleaseRepository,
    sourceUse: SourceUseReceiptProvider | undefined,
    private readonly cosign: PhysicianCatalogCosignProvider | undefined,
    private readonly profiles: ClinicMedicalProfileRepository | undefined,
    now = () => new Date(),
  ) {
    super(repository, sourceUse, now);
  }

  private async admitted(
    principal: AuthenticatedPrincipal,
    scope: ResourceScope,
    correlationId: string,
    id: string,
  ) {
    const actor = this.actor(
      principal,
      scope,
      correlationId,
      authorizationActionIds.CONDITION_CONFIRM,
    );
    const qualification = principal.clinicalQualifications.find(
      (q) =>
        q.active &&
        q.type === "PHYSICIAN" &&
        q.tenantId === scope.tenantId &&
        q.clinicId === scope.clinicId &&
        q.practitionerReference?.startsWith("PractitionerRole/"),
    );
    if (actor.role !== "DOCTOR" || !qualification)
      throw new AppError(
        403,
        "DIAGNOSIS_CATALOG_FORBIDDEN",
        "缺少当前诊所有效医师绑定。",
      );
    z.uuid().parse(id);
    const record = (await this.profiles?.find(scope)) ?? null;
    if (
      record &&
      (record.tenantId !== scope.tenantId || record.clinicId !== scope.clinicId)
    )
      throw new AppError(
        403,
        "DIAGNOSIS_CATALOG_FORBIDDEN",
        "诊所医学范围不一致。",
      );
    if (await this.profiles?.findPendingWrite(scope))
      throw new AppError(
        409,
        "DIAGNOSIS_PROFILE_CONFLICT",
        "诊所医学配置变更结果待核对。",
      );
    const profile = toClinicMedicalProfileView(record);
    if (!profile.configured)
      throw new AppError(
        409,
        "DIAGNOSIS_PROFILE_REQUIRED",
        "请先配置并审核诊所医学类型。",
      );
    assertDiagnosisSystemAllowed({
      view: profile,
      system: NHC_ICD10_CLINICAL_SYSTEM,
    });
    const data = await this.repository.read(actor, id);
    const checked = validateDiagnosisCatalogPreview(data.preview);
    if (
      !checked.ok ||
      checked.preview.generatedBy !==
        "services/integration/src/scripts/preview-nhc-2022-catalog.ts" ||
      data.release.sourceSha256 !== checked.preview.source.sourceSha256 ||
      data.release.previewSha256 !== checked.preview.contentSha256 ||
      data.release.datasetVersion !== checked.preview.source.datasetVersion ||
      data.release.reviewStatus !== "APPROVED"
    )
      throw new AppError(
        409,
        "DIAGNOSIS_CATALOG_NOT_ADMITTED",
        "此目录版本尚未获准正式使用。",
      );
    const now = this.now();
    const sourceUse = validateSourceUseReceipt(
      await this.sourceUse?.read(scope, data.release.sourceSha256),
      scope,
      checked.preview,
      now,
    );
    const savedUse = validateSourceUseReceipt(
      data.sourceUseReceipt,
      scope,
      checked.preview,
      now,
    );
    if (
      !sourceUse ||
      !savedUse ||
      hashCanonicalJson(sourceUse) !== hashCanonicalJson(savedUse)
    )
      throw new AppError(
        409,
        "DIAGNOSIS_SOURCE_USE_REQUIRED",
        "此目录版本缺少一致且有效的使用依据。",
      );
    const cosign = validatePhysicianCatalogCosign(
      await this.cosign?.read(scope, id),
      scope,
      data.release,
      profile,
      sourceUse,
      now,
    );
    if (
      !cosign ||
      cosign.practitionerRoleReference !== qualification.practitionerReference
    )
      throw new AppError(
        409,
        "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED",
        "请完成本诊所此目录版本的医师会签与现行资格核验。",
      );
    const entries = checked.preview.entries.filter(
      (row) =>
        row.kind === "PRIMARY" &&
        !row.additionalCode &&
        /^[A-Z][0-9]{2}(?:\.[0-9A-Za-z]+)?$/.test(row.mainCode) &&
        row.display === row.display.trim(),
    );
    const selection = (sourceRow: number): DiagnosisCatalogSelection => ({
      releaseId: id,
      releaseVersion: data.release.version,
      sourceSha256: data.release.sourceSha256,
      previewSha256: data.release.previewSha256,
      datasetVersion: data.release.datasetVersion,
      medicalProfileVersion: profile.version,
      sourceRow,
      cosignId: cosign.id,
    });
    return {
      entries,
      selection,
      qualification,
      release: data.release,
      cosign,
      validUntil: new Date(
        Math.min(
          Date.parse(cosign.validUntil),
          Date.parse(sourceUse.validUntil),
        ),
      ).toISOString(),
    };
  }
  async search(
    principal: AuthenticatedPrincipal,
    scope: ResourceScope,
    correlationId: string,
    id: string,
    input: string,
  ) {
    const query = z.string().trim().min(1).max(100).parse(input);
    const data = await this.admitted(principal, scope, correlationId, id);
    const rows = new Map(data.entries.map((row) => [row.sourceRow, row]));
    const entries = rankDiagnosisCodeMatches(
      data.entries.map((row) => ({
        code: row.mainCode,
        display: row.display,
        sourceRow: row.sourceRow,
      })),
      query,
      50,
    ).map((match) => {
      const row = rows.get(match.sourceRow!)!;
      return {
        system: NHC_ICD10_CLINICAL_SYSTEM,
        code: row.mainCode,
        display: row.display,
        catalogSelection: data.selection(row.sourceRow),
      };
    });
    return {
      entries,
      usableForFormalDiagnosis: true as const,
      releaseId: id,
      datasetVersion: data.release.datasetVersion,
      validUntil: data.validUntil,
    };
  }
  async assertSelection(
    principal: AuthenticatedPrincipal,
    scope: ResourceScope,
    correlationId: string,
    input: DiagnosisCatalogSelection,
    codes: readonly {
      system: string;
      code: string;
      display?: string | undefined;
    }[],
    practitionerRoleReference: string,
  ) {
    const selected = diagnosisCatalogSelectionSchema.parse(input);
    const data = await this.admitted(
      principal,
      scope,
      correlationId,
      selected.releaseId,
    );
    const row = data.entries.find((e) => e.sourceRow === selected.sourceRow);
    if (
      data.qualification.practitionerReference !== practitionerRoleReference ||
      !row ||
      codes.length !== 1 ||
      codes[0]?.system !== NHC_ICD10_CLINICAL_SYSTEM ||
      codes[0].code !== row.mainCode ||
      codes[0].display !== row.display ||
      hashCanonicalJson(selected) !==
        hashCanonicalJson(data.selection(row.sourceRow))
    )
      throw new AppError(
        409,
        "DIAGNOSIS_CATALOG_SELECTION_CONFLICT",
        "诊断选择与获准的目录或诊所版本不一致，请重新检索并确认。",
      );
  }
}
