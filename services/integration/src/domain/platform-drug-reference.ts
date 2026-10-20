/**
 * 平台药品参考与诊所调用。
 *
 * 药品身份只保存一份。诊所调用时留下诊所、医师和就诊。患者病历、处方和库存不进入这份参考。
 * 诊所自己的用法另存，不改平台那一份。本模块不发布知识，也不读取其他诊所的病历。
 */

const patientFields = [
  "patientId",
  "prescriptionId",
  "stockQuantity",
  "warehouseId",
] as const;

export interface PlatformDrugReference {
  referenceId: string;
  approvalNumber: string;
  genericName: string;
  dosageForm: string;
  strength: string;
  manufacturer: string;
  contentSha256: string | null;
}

export interface PlatformDrugReferenceRead {
  referenceId: string;
  tenantId: string;
  clinicId: string;
  practitionerId: string;
  encounterId: string;
  readAt: string;
}

export interface ClinicDrugRegimenOverlay {
  overlayId: string;
  platformReferenceId: string;
  tenantId: string;
  clinicId: string;
  indication: string;
  dose: string;
  route: string;
}

export type PlatformDrugReferenceCode =
  | "PLATFORM_REFERENCE_PATIENT_DATA_FORBIDDEN"
  | "PLATFORM_REFERENCE_READ_CONTEXT_REQUIRED"
  | "CLINIC_OVERLAY_SCOPE_MISMATCH"
  | "CLINIC_OVERLAY_INCOMPLETE";

type Failed = { ok: false; code: PlatformDrugReferenceCode; message: string };

function requiredText(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function platformReferenceContainsPatientData(
  record: object,
): boolean {
  const row = record as Record<string, unknown>;
  return patientFields.some((field) => {
    const value = row[field];
    return typeof value === "string" ? value.trim().length > 0 : value != null;
  });
}

export function readPlatformDrugReference(input: {
  reference: PlatformDrugReference;
  tenantId: string;
  clinicId: string;
  practitionerId: string;
  encounterId: string;
  readAt: string;
}):
  | { ok: true; reference: PlatformDrugReference; read: PlatformDrugReferenceRead }
  | Failed {
  if (platformReferenceContainsPatientData(input.reference)) {
    return {
      ok: false,
      code: "PLATFORM_REFERENCE_PATIENT_DATA_FORBIDDEN",
      message: "平台药品参考不得保存患者、处方或库存。",
    };
  }
  if (
    !requiredText(input.tenantId) ||
    !requiredText(input.clinicId) ||
    !requiredText(input.practitionerId) ||
    !requiredText(input.encounterId) ||
    !requiredText(input.readAt)
  ) {
    return {
      ok: false,
      code: "PLATFORM_REFERENCE_READ_CONTEXT_REQUIRED",
      message: "调用平台药品参考必须记下诊所、医师和就诊。",
    };
  }
  return {
    ok: true,
    reference: input.reference,
    read: {
      referenceId: input.reference.referenceId,
      tenantId: input.tenantId.trim(),
      clinicId: input.clinicId.trim(),
      practitionerId: input.practitionerId.trim(),
      encounterId: input.encounterId.trim(),
      readAt: input.readAt.trim(),
    },
  };
}

export function createClinicDrugRegimenOverlay(input: {
  overlayId: string;
  reference: PlatformDrugReference;
  tenantId: string;
  clinicId: string;
  indication: string;
  dose: string;
  route: string;
}):
  | {
      ok: true;
      reference: PlatformDrugReference;
      overlay: ClinicDrugRegimenOverlay;
    }
  | Failed {
  if (platformReferenceContainsPatientData(input.reference)) {
    return {
      ok: false,
      code: "PLATFORM_REFERENCE_PATIENT_DATA_FORBIDDEN",
      message: "平台药品参考不得保存患者、处方或库存。",
    };
  }
  if (
    !requiredText(input.overlayId) ||
    !requiredText(input.tenantId) ||
    !requiredText(input.clinicId) ||
    !requiredText(input.indication) ||
    !requiredText(input.dose) ||
    !requiredText(input.route)
  ) {
    return {
      ok: false,
      code: "CLINIC_OVERLAY_INCOMPLETE",
      message: "诊所用法必须写明本诊所、适应证、剂量和途径。",
    };
  }
  return {
    ok: true,
    reference: input.reference,
    overlay: {
      overlayId: input.overlayId.trim(),
      platformReferenceId: input.reference.referenceId,
      tenantId: input.tenantId.trim(),
      clinicId: input.clinicId.trim(),
      indication: input.indication.trim(),
      dose: input.dose.trim(),
      route: input.route.trim(),
    },
  };
}

export function readClinicDrugRegimenOverlay(input: {
  overlay: ClinicDrugRegimenOverlay;
  tenantId: string;
  clinicId: string;
}): { ok: true; overlay: ClinicDrugRegimenOverlay } | Failed {
  if (
    input.overlay.tenantId !== input.tenantId.trim() ||
    input.overlay.clinicId !== input.clinicId.trim()
  ) {
    return {
      ok: false,
      code: "CLINIC_OVERLAY_SCOPE_MISMATCH",
      message: "诊所自己的用法只供这家诊所读取。",
    };
  }
  return { ok: true, overlay: input.overlay };
}
