import { z } from "zod";

export const inventoryStatuses = [
  "IN_STOCK",
  "OUT_OF_STOCK",
  "NOT_TRACKED",
  "UNAVAILABLE",
] as const;

export type InventoryStatus = (typeof inventoryStatuses)[number];

export const reportedInventoryStatuses = ["IN_STOCK", "OUT_OF_STOCK"] as const;

export type ReportedInventoryStatus =
  (typeof reportedInventoryStatuses)[number];

export const localInventoryStatusSourceSystem = "LOCAL_MVP_STATUS" as const;

export type InventoryStatusSourceSystem =
  typeof localInventoryStatusSourceSystem;

export interface InventoryStatusSource {
  system: InventoryStatusSourceSystem;
  label: string;
}

export interface InventoryStatusSnapshot {
  drugId: string;
  status: InventoryStatus;
  source: InventoryStatusSource | null;
  sourceUpdatedAt: string | null;
  validUntil: string | null;
  evaluatedAt: string;
}

const sourceSchema = z.object({
  system: z.literal(localInventoryStatusSourceSystem),
  label: z.string().trim().min(1).max(128),
});

export const inventoryStatusSnapshotSchema = z.object({
  drugId: z.string().uuid(),
  status: z.enum(inventoryStatuses),
  source: sourceSchema.nullable(),
  sourceUpdatedAt: z.string().datetime({ offset: true }).nullable(),
  validUntil: z.string().datetime({ offset: true }).nullable(),
  evaluatedAt: z.string().datetime({ offset: true }),
});

export function inventoryStatusSourceLabel(
  sourceSystem: InventoryStatusSourceSystem,
): string {
  if (sourceSystem === localInventoryStatusSourceSystem) {
    return "本地 MVP 库存状态快照";
  }

  return sourceSystem;
}
