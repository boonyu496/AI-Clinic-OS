import type { PrescriptionLineInput } from "../api/clinic-api";

export const PRESCRIPTION_REUSE_LINE_LIMIT = 20;

export interface PrescriptionReuseLine {
  catalogItemId: string;
  drugCode: string;
  drugDisplayName: string;
  allergenCodes: string[];
  doseAmount: string;
  doseUnit: PrescriptionLineInput["doseUnit"];
  route: PrescriptionLineInput["route"];
  frequency: PrescriptionLineInput["frequency"];
  durationDays: string;
  totalQuantity: string;
  dispensingUnit: PrescriptionLineInput["dispensingUnit"];
  doseUnitLabel?: string;
  routeLabel?: string;
  frequencyLabel?: string;
  dispensingUnitLabel?: string;
}

export interface PrescriptionHistorySource {
  encounterId: string;
  startedAt?: string;
  clinicianDisplay?: string;
  prescriptionId: string;
  version: number;
  lines: PrescriptionReuseLine[];
}

export interface FrequentCatalogPin {
  catalogItemId: string;
  drugCode: string;
  drugDisplayName: string;
  allergenCodes: string[];
}

export function toReuseLine(
  line: PrescriptionReuseLine,
  nextLineId: string,
): PrescriptionLineInput {
  return {
    lineId: nextLineId,
    catalogItemId: line.catalogItemId,
    drugCode: line.drugCode,
    drugDisplayName: line.drugDisplayName,
    allergenCodes: [...(line.allergenCodes ?? [])],
    doseAmount: line.doseAmount,
    doseUnit: line.doseUnit,
    route: line.route,
    frequency: line.frequency,
    durationDays: line.durationDays,
    totalQuantity: line.totalQuantity,
    dispensingUnit: line.dispensingUnit,
    ...(line.doseUnitLabel ? { doseUnitLabel: line.doseUnitLabel } : {}),
    ...(line.routeLabel ? { routeLabel: line.routeLabel } : {}),
    ...(line.frequencyLabel ? { frequencyLabel: line.frequencyLabel } : {}),
    ...(line.dispensingUnitLabel
      ? { dispensingUnitLabel: line.dispensingUnitLabel }
      : {}),
  };
}

export function frequentCatalogPins(
  sources: PrescriptionHistorySource[],
): FrequentCatalogPin[] {
  const pins: FrequentCatalogPin[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    for (const line of source.lines) {
      if (!line.catalogItemId || seen.has(line.catalogItemId)) continue;
      seen.add(line.catalogItemId);
      pins.push({
        catalogItemId: line.catalogItemId,
        drugCode: line.drugCode,
        drugDisplayName: line.drugDisplayName,
        allergenCodes: [...(line.allergenCodes ?? [])],
      });
    }
  }
  return pins;
}

function lineIsBlank<
  T extends { catalogItemId?: string; drugDisplayName?: string },
>(line: T): boolean {
  return !line.catalogItemId && !line.drugDisplayName?.trim();
}

export function mergeCopiedHistoryLines<
  T extends { catalogItemId?: string; drugDisplayName?: string },
>(
  current: T[],
  copied: T[],
  limit = PRESCRIPTION_REUSE_LINE_LIMIT,
): { ok: true; lines: T[] } | { ok: false; message: string } {
  const retained = current.filter((line) => !lineIsBlank(line));
  const next = [...retained, ...copied];
  if (next.length > limit) {
    return {
      ok: false,
      message: `复制后将超过 ${limit} 行。请先减少当前草稿行，再复制历史处方。`,
    };
  }
  if (next.length === 0) {
    return { ok: false, message: "该历史处方没有可复制的药品行。" };
  }
  return { ok: true, lines: next };
}

export const MIXED_COPY_SOURCE_MESSAGE =
  "已有来自另一份已签署处方的复制。请先清空当前药品行后再复制另一份，以免来源无法追溯。";

export function copiedFromTrace(source: {
  encounterId: string;
  prescriptionId: string;
  version: number;
}): string {
  return `来源就诊 ${source.encounterId}，处方 ${source.prescriptionId}，版本 ${source.version}`;
}
