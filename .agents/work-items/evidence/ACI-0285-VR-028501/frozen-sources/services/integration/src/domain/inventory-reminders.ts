import { z } from "zod";
import {
  businessDateInClinicTimezone,
  todayTaskBoardClinicTimezone,
} from "./today-task-board.js";
import type { InventoryBatchRecord } from "./inventory-batch-read-model.js";

export const inventoryReminderContractVersion =
  "aci0184-inventory-reminders-v1" as const;
export const inventoryReminderClinicTimezone = todayTaskBoardClinicTimezone;
export const inventoryReminderNearExpiryWindowDays = 30 as const;
export const inventoryReminderMaxItemCodes = 32 as const;

export const inventoryReminderKinds = [
  "NEAR_EXPIRY",
  "EXPIRED_AVAILABLE",
  "QUARANTINED",
] as const;
export type InventoryReminderKind = (typeof inventoryReminderKinds)[number];

export const inventoryReminderCatalogStatuses = [
  "CONFIGURED",
  "UNCONFIGURED_ITEM_LIST",
] as const;
export type InventoryReminderCatalogStatus =
  (typeof inventoryReminderCatalogStatuses)[number];

const scopedItemCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/);

export const inventoryReminderCopy = {
  unconfigured: "库存效期提醒尚未配置。",
  auditFailed: "库存效期提醒审计写入失败，系统不会返回提醒。",
  accessForbidden: "无权读取当前诊所的库存效期提醒。",
  aiCannotRead: "AI 不能读取库存效期提醒。",
  informationalOnly: "库存效期提醒是经营只读信息，不是发药、处方或安全检查。",
} as const;

export class InventoryReminderRuleError extends Error {
  readonly httpStatus = 409;
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "InventoryReminderRuleError";
  }
}

export interface InventoryReminderItem {
  kind: InventoryReminderKind;
  erpItemCode: string;
  batchId: string;
  batchNumber: string;
  warehouseCode: string;
  expiryDate: string;
}

export interface InventoryReminderBoard {
  contractVersion: typeof inventoryReminderContractVersion;
  clinicTimezone: typeof inventoryReminderClinicTimezone;
  sourceOfTruth: "ERPNEXT_MARLEY";
  informationalOnly: true;
  nearExpiryWindowDays: typeof inventoryReminderNearExpiryWindowDays;
  asOfDate: string;
  catalogStatus: InventoryReminderCatalogStatus;
  counts: {
    nearExpiry: number;
    expiredAvailable: number;
    quarantined: number;
  };
  reminders: InventoryReminderItem[];
}

export function parseInventoryReminderItemCodes(
  raw: string | undefined,
): string[] {
  if (!raw || raw.trim() === "") return [];
  const unique = [
    ...new Set(
      raw
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0),
    ),
  ];
  if (unique.length > inventoryReminderMaxItemCodes) {
    throw new InventoryReminderRuleError(
      "INVENTORY_REMINDER_ITEM_LIST_TOO_LONG",
      "库存效期提醒药品清单最多 32 个编码。",
    );
  }
  return unique.map((code) => scopedItemCode.parse(code));
}

export function inventoryReminderAsOfDate(now: Date = new Date()): string {
  return businessDateInClinicTimezone(now);
}

function addCalendarDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function hasAvailableQuantity(batch: InventoryBatchRecord): boolean {
  return !/^0(?:\.0+)?$/.test(batch.availableBaseQuantity);
}

function classifyBatch(
  batch: InventoryBatchRecord,
  asOfDate: string,
  nearExpiryUntil: string,
): InventoryReminderKind | undefined {
  if (!hasAvailableQuantity(batch)) return undefined;
  if (batch.qualityStatus === "QUARANTINED") return "QUARANTINED";
  if (batch.qualityStatus !== "AVAILABLE") return undefined;
  if (batch.expiryDate < asOfDate) return "EXPIRED_AVAILABLE";
  if (batch.expiryDate <= nearExpiryUntil) return "NEAR_EXPIRY";
  return undefined;
}

export function assembleInventoryReminders(input: {
  asOfDate: string;
  catalogStatus: InventoryReminderCatalogStatus;
  tenantId: string;
  clinicId: string;
  snapshots: readonly {
    tenantId: string;
    clinicId: string;
    erpItemCode: string;
    batches: readonly InventoryBatchRecord[];
  }[];
}): InventoryReminderBoard {
  const nearExpiryUntil = addCalendarDays(
    input.asOfDate,
    inventoryReminderNearExpiryWindowDays,
  );
  const reminders = input.snapshots
    .filter(
      (snapshot) =>
        snapshot.tenantId === input.tenantId &&
        snapshot.clinicId === input.clinicId,
    )
    .flatMap((snapshot) =>
      snapshot.batches.flatMap((batch) => {
        const kind = classifyBatch(batch, input.asOfDate, nearExpiryUntil);
        if (!kind) return [];
        return [
          {
            kind,
            erpItemCode: snapshot.erpItemCode,
            batchId: batch.batchId,
            batchNumber: batch.batchNumber,
            warehouseCode: batch.warehouseCode,
            expiryDate: batch.expiryDate,
          } satisfies InventoryReminderItem,
        ];
      }),
    )
    .sort((left, right) => {
      const kindOrder =
        inventoryReminderKinds.indexOf(left.kind) -
        inventoryReminderKinds.indexOf(right.kind);
      if (kindOrder !== 0) return kindOrder;
      const byExpiry = left.expiryDate.localeCompare(right.expiryDate);
      if (byExpiry !== 0) return byExpiry;
      const byItem = left.erpItemCode.localeCompare(right.erpItemCode);
      return byItem !== 0 ? byItem : left.batchId.localeCompare(right.batchId);
    });

  return {
    contractVersion: inventoryReminderContractVersion,
    clinicTimezone: inventoryReminderClinicTimezone,
    sourceOfTruth: "ERPNEXT_MARLEY",
    informationalOnly: true,
    nearExpiryWindowDays: inventoryReminderNearExpiryWindowDays,
    asOfDate: input.asOfDate,
    catalogStatus: input.catalogStatus,
    counts: {
      nearExpiry: reminders.filter((item) => item.kind === "NEAR_EXPIRY")
        .length,
      expiredAvailable: reminders.filter(
        (item) => item.kind === "EXPIRED_AVAILABLE",
      ).length,
      quarantined: reminders.filter((item) => item.kind === "QUARANTINED")
        .length,
    },
    reminders,
  };
}
