import { z } from "zod";
import { drugDoseProfileSchema, type DrugDoseProfile } from "./drug-dose.js";

export const drugCatalogStatuses = ["ACTIVE", "INACTIVE", "ARCHIVED"] as const;

export type DrugCatalogStatus = (typeof drugCatalogStatuses)[number];

export const localDrugCatalogSourceSystem = "LOCAL_MVP" as const;

export type DrugCatalogSourceSystem = typeof localDrugCatalogSourceSystem;

const optionalText = z.string().trim().min(1).max(256).optional();

export const drugCatalogSearchSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
});

export interface DrugCatalogItem {
  id: string;
  name: string;
  genericName?: string;
  brandName?: string;
  specification?: string;
  manufacturer?: string;
  inventoryItemCode?: string;
  dosageForm?: string;
  category?: string;
  clinicalCode?: string;
  baseStockUnit: string;
  status: DrugCatalogStatus;
  sourceSystem: DrugCatalogSourceSystem;
  createdAt: string;
  updatedAt: string;
  doseProfile?: DrugDoseProfile;
}

export const drugCatalogItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(256),
  genericName: optionalText,
  brandName: optionalText,
  specification: optionalText,
  manufacturer: optionalText,
  inventoryItemCode: optionalText,
  dosageForm: optionalText,
  category: optionalText,
  clinicalCode: optionalText,
  baseStockUnit: z.string().trim().min(1).max(64),
  status: z.enum(drugCatalogStatuses),
  sourceSystem: z.literal(localDrugCatalogSourceSystem),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  doseProfile: drugDoseProfileSchema.optional(),
});
