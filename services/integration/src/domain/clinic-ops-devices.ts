import { z } from "zod";

export const clinicOpsDeviceContractVersion =
  "aci0132-device-inventory-v1" as const;

export const clinicDeviceRoles = [
  "PRESCRIPTION_PRINTER",
  "RECEIPT_PRINTER",
  "LABEL_PRINTER",
  "BARCODE_SCANNER",
] as const;

export type ClinicDeviceRole = (typeof clinicDeviceRoles)[number];

export const licensedDeviceChannels = [
  "BROWSER_OS_PRINT",
  "HID_KEYBOARD_WEDGE",
] as const;

export type LicensedDeviceChannel = (typeof licensedDeviceChannels)[number];

export const printDocumentKinds = [
  "FORMAL_PRESCRIPTION",
  "DISPENSE_LABEL",
  "RECEIPT",
] as const;

export type PrintDocumentKind = (typeof printDocumentKinds)[number];

export const printAttemptOutcomes = [
  "ATTEMPTED",
  "SUCCEEDED",
  "FAILED",
] as const;

export const osPrinterAbsentFailureCode = "OS_PRINTER_ABSENT" as const;

export const computerPrinterPolicy = {
  channel: "BROWSER_OS_PRINT",
  dedicatedPrinterRequired: false,
  blocksCareWhenAbsent: false,
  absentFailureCode: osPrinterAbsentFailureCode,
} as const;

export type PrintAttemptOutcome = (typeof printAttemptOutcomes)[number];

export const barcodeScanPurposes = ["DRUG_LOOKUP", "BATCH_LOOKUP"] as const;
export type BarcodeScanPurpose = (typeof barcodeScanPurposes)[number];

export const barcodeScanOutcomes = [
  "MATCHED",
  "UNRECOGNIZED",
  "AMBIGUOUS",
] as const;

export type BarcodeScanOutcome = (typeof barcodeScanOutcomes)[number];

const scopedId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);

export const requiredChannelByRole: Record<
  ClinicDeviceRole,
  LicensedDeviceChannel
> = {
  PRESCRIPTION_PRINTER: "BROWSER_OS_PRINT",
  RECEIPT_PRINTER: "BROWSER_OS_PRINT",
  LABEL_PRINTER: "BROWSER_OS_PRINT",
  BARCODE_SCANNER: "HID_KEYBOARD_WEDGE",
};

export const deviceRoleByDocumentKind: Record<
  PrintDocumentKind,
  ClinicDeviceRole
> = {
  FORMAL_PRESCRIPTION: "PRESCRIPTION_PRINTER",
  DISPENSE_LABEL: "LABEL_PRINTER",
  RECEIPT: "RECEIPT_PRINTER",
};

export const clinicOpsDeviceCopy = {
  unconfigured: "诊所设备映射尚未配置。",
  inventoryStrategy:
    "设备无关：只登记逻辑角色到操作系统/浏览器通用打印或 HID 键盘仿真。",
  vendorSdkForbidden: "禁止绑定厂商 SDK 或具体设备型号。",
  d06bOpen: "具体型号、驱动与纸张模板仍属 D-06B，本切片不关闭。",
  roleUnmapped: "扫码枪角色尚未映射到 HID 键盘仿真通道。",
  osPrintDefault:
    "处方、标签和收据走这台电脑的系统打印接口。诊所可以没有专用打印机；没有打印机时只记下未打出，不阻断看诊、收费或发药。",
  channelNotLicensed:
    "只允许操作系统/浏览器通用打印或 HID 键盘仿真，不能使用厂商 SDK。",
  channelRoleMismatch: "该设备角色只能映射到许可的通用通道。",
  duplicateRole: "同一诊所每个设备角色只能有一条映射。",
  printDoesNotMutate:
    "打印重试只记录操作尝试，不会改写已签处方、库存过账或收费事实。",
  alreadySucceeded: "该打印任务已成功，无需重试。",
  scanDoesNotAct: "扫码只返回查找候选，不会发药、收费或跳过规格批次核验。",
  scanEmpty: "扫码内容为空，请重新扫描。",
  scanUnrecognized: "未识别该条码，可以重新扫描。",
  scanAmbiguous: "条码对应多条目录记录，请人工选择，系统不会自动发药。",
  aiCannotUse: "AI 不能读取或写入设备映射、打印重试或扫码。",
  accessForbidden: "无权访问当前诊所的设备、打印重试或扫码。",
  auditFailed: "设备与打印扫码审计写入失败，系统不会保存结果。",
} as const;

export class ClinicOpsDeviceRuleError extends Error {
  readonly httpStatus = 409;
  constructor(
    readonly code: string,
    message: string,
    readonly statusOverride?: number,
  ) {
    super(message);
    this.name = "ClinicOpsDeviceRuleError";
  }
}

export const deviceMappingSchema = z
  .object({
    deviceRole: z.enum(clinicDeviceRoles),
    channel: z.string().trim().min(1).max(64),
    displayLabel: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const deviceMapUpsertSchema = z
  .object({
    mappings: z.array(deviceMappingSchema).max(clinicDeviceRoles.length),
  })
  .strict();

export type DeviceMapUpsertInput = z.infer<typeof deviceMapUpsertSchema>;

export interface ClinicDeviceMapping {
  deviceRole: ClinicDeviceRole;
  channel: LicensedDeviceChannel;
  displayLabel?: string;
}

export interface ClinicDeviceMap {
  tenantId: string;
  clinicId: string;
  contractVersion: typeof clinicOpsDeviceContractVersion;
  inventoryStrategy: "DEVICE_AGNOSTIC";
  d06bClosed: false;
  mappings: ClinicDeviceMapping[];
  unmappedRoles: ClinicDeviceRole[];
}

export const printAttemptCreateSchema = z
  .object({
    documentKind: z.enum(printDocumentKinds),
    sourceKind: z.enum(["PRESCRIPTION", "DISPENSE", "CHARGE", "PRINT"]),
    sourceId: scopedId,
    encounterId: scopedId.optional(),
    outcome: z.enum(printAttemptOutcomes),
    failureCode: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

export type PrintAttemptCreateInput = z.infer<typeof printAttemptCreateSchema>;

export interface PrintJob {
  id: string;
  tenantId: string;
  clinicId: string;
  documentKind: PrintDocumentKind;
  deviceRole: ClinicDeviceRole;
  channel: LicensedDeviceChannel;
  sourceKind: PrintAttemptCreateInput["sourceKind"];
  sourceId: string;
  encounterId?: string;
  attemptNo: number;
  outcome: PrintAttemptOutcome;
  failureCode?: string;
  mutatesSource: false;
  reprintAuthorized: boolean;
  recordedAt: string;
}

export const barcodeScanCreateSchema = z
  .object({
    rawInput: z.string().min(1).max(256),
    purpose: z.enum(barcodeScanPurposes),
  })
  .strict();

export type BarcodeScanCreateInput = z.infer<typeof barcodeScanCreateSchema>;

export interface CatalogScanItem {
  id: string;
  name: string;
  genericName?: string;
  brandName?: string;
}

export interface BarcodeScanCandidate {
  drugId: string;
  displayName: string;
}

export interface BarcodeScanResult {
  scanId: string;
  purpose: BarcodeScanPurpose;
  outcome: BarcodeScanOutcome;
  payloadLength: number;
  candidates: BarcodeScanCandidate[];
  autoDispense: false;
  autoCharge: false;
  retryable: boolean;
  channel: "HID_KEYBOARD_WEDGE";
}

function isLicensedChannel(channel: string): channel is LicensedDeviceChannel {
  return (licensedDeviceChannels as readonly string[]).includes(channel);
}

export function assembleDeviceMap(input: {
  tenantId: string;
  clinicId: string;
  mappings: DeviceMapUpsertInput["mappings"];
}): ClinicDeviceMap {
  const seen = new Set<ClinicDeviceRole>();
  const mappings: ClinicDeviceMapping[] = input.mappings.map((item) => {
    if (seen.has(item.deviceRole)) {
      throw new ClinicOpsDeviceRuleError(
        "DEVICE_ROLE_DUPLICATE",
        clinicOpsDeviceCopy.duplicateRole,
      );
    }
    seen.add(item.deviceRole);
    if (!isLicensedChannel(item.channel)) {
      throw new ClinicOpsDeviceRuleError(
        "DEVICE_CHANNEL_NOT_LICENSED",
        clinicOpsDeviceCopy.channelNotLicensed,
      );
    }
    if (requiredChannelByRole[item.deviceRole] !== item.channel) {
      throw new ClinicOpsDeviceRuleError(
        "DEVICE_CHANNEL_ROLE_MISMATCH",
        clinicOpsDeviceCopy.channelRoleMismatch,
      );
    }
    return {
      deviceRole: item.deviceRole,
      channel: item.channel,
      ...(item.displayLabel ? { displayLabel: item.displayLabel } : {}),
    };
  });
  return {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    contractVersion: clinicOpsDeviceContractVersion,
    inventoryStrategy: "DEVICE_AGNOSTIC",
    d06bClosed: false,
    mappings,
    unmappedRoles: clinicDeviceRoles.filter((role) => !seen.has(role)),
  };
}

export function requireMappedChannel(
  deviceMap: ClinicDeviceMap,
  role: ClinicDeviceRole,
): LicensedDeviceChannel {
  const mapping = deviceMap.mappings.find((item) => item.deviceRole === role);
  if (!mapping) {
    throw new ClinicOpsDeviceRuleError(
      "DEVICE_ROLE_UNMAPPED",
      clinicOpsDeviceCopy.roleUnmapped,
    );
  }
  return mapping.channel;
}

export function resolvePrintChannel(
  deviceMap: ClinicDeviceMap,
  role: ClinicDeviceRole,
): LicensedDeviceChannel {
  if (role === "BARCODE_SCANNER") {
    return requireMappedChannel(deviceMap, role);
  }
  const mapping = deviceMap.mappings.find((item) => item.deviceRole === role);
  return mapping?.channel ?? computerPrinterPolicy.channel;
}

export function recordPrintAttempt(input: {
  jobId: string;
  tenantId: string;
  clinicId: string;
  deviceMap: ClinicDeviceMap;
  createInput: PrintAttemptCreateInput;
  recordedAt: string;
  attemptNo?: number;
}): PrintJob {
  const deviceRole = deviceRoleByDocumentKind[input.createInput.documentKind];
  const channel = resolvePrintChannel(input.deviceMap, deviceRole);
  if (
    input.createInput.outcome === "FAILED" &&
    !input.createInput.failureCode
  ) {
    throw new ClinicOpsDeviceRuleError(
      "PRINT_FAILURE_CODE_REQUIRED",
      "打印失败必须记录失败码，不能假装成功。",
      400,
    );
  }
  return {
    id: input.jobId,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    documentKind: input.createInput.documentKind,
    deviceRole,
    channel,
    sourceKind: input.createInput.sourceKind,
    sourceId: input.createInput.sourceId,
    ...(input.createInput.encounterId
      ? { encounterId: input.createInput.encounterId }
      : {}),
    attemptNo: input.attemptNo ?? 1,
    outcome: input.createInput.outcome,
    ...(input.createInput.failureCode
      ? { failureCode: input.createInput.failureCode }
      : {}),
    mutatesSource: false,
    reprintAuthorized: input.createInput.outcome !== "SUCCEEDED",
    recordedAt: input.recordedAt,
  };
}

export function retryPrintJob(input: {
  job: PrintJob;
  deviceMap: ClinicDeviceMap;
  recordedAt: string;
}): PrintJob {
  if (input.job.outcome === "SUCCEEDED") {
    throw new ClinicOpsDeviceRuleError(
      "PRINT_ALREADY_SUCCEEDED",
      clinicOpsDeviceCopy.alreadySucceeded,
    );
  }
  const channel = resolvePrintChannel(input.deviceMap, input.job.deviceRole);
  return {
    id: input.job.id,
    tenantId: input.job.tenantId,
    clinicId: input.job.clinicId,
    documentKind: input.job.documentKind,
    deviceRole: input.job.deviceRole,
    channel,
    sourceKind: input.job.sourceKind,
    sourceId: input.job.sourceId,
    ...(input.job.encounterId ? { encounterId: input.job.encounterId } : {}),
    attemptNo: input.job.attemptNo + 1,
    outcome: "ATTEMPTED",
    mutatesSource: false,
    reprintAuthorized: true,
    recordedAt: input.recordedAt,
  };
}

export function decodeHidWedge(rawInput: string): string {
  const payload = rawInput.replace(/[\r\n\t]+$/g, "").trim();
  if (!payload) {
    throw new ClinicOpsDeviceRuleError(
      "SCAN_EMPTY",
      clinicOpsDeviceCopy.scanEmpty,
      400,
    );
  }
  if (payload.length > 128) {
    throw new ClinicOpsDeviceRuleError(
      "SCAN_PAYLOAD_TOO_LONG",
      "扫码内容过长，请重新扫描。",
      400,
    );
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(payload)) {
    throw new ClinicOpsDeviceRuleError(
      "SCAN_PAYLOAD_INVALID",
      "扫码内容包含非法控制字符，请重新扫描。",
      400,
    );
  }
  return payload;
}

function matchesCatalogItem(item: CatalogScanItem, payload: string): boolean {
  const needle = payload.toLowerCase();
  return (
    item.id === payload ||
    item.name.toLowerCase() === needle ||
    item.genericName?.toLowerCase() === needle ||
    item.brandName?.toLowerCase() === needle
  );
}

export function resolveCatalogScan(input: {
  scanId: string;
  purpose: BarcodeScanPurpose;
  payload: string;
  items: readonly CatalogScanItem[];
}): BarcodeScanResult {
  const matches = input.items.filter((item) =>
    matchesCatalogItem(item, input.payload),
  );
  const candidates = matches.map((item) => ({
    drugId: item.id,
    displayName: item.name,
  }));
  const outcome: BarcodeScanOutcome =
    candidates.length === 1
      ? "MATCHED"
      : candidates.length === 0
        ? "UNRECOGNIZED"
        : "AMBIGUOUS";
  return {
    scanId: input.scanId,
    purpose: input.purpose,
    outcome,
    payloadLength: input.payload.length,
    candidates,
    autoDispense: false,
    autoCharge: false,
    retryable: outcome !== "MATCHED",
    channel: "HID_KEYBOARD_WEDGE",
  };
}
