export const tcmProcessingCodes = ["RAW", "PREPARED"] as const;

export type TcmProcessingCode = (typeof tcmProcessingCodes)[number];

export const tcmProcessingCatalogVersion =
  "clinic.p0.tcm-core.processing-v1" as const;

export function isTcmProcessingCode(value: string): value is TcmProcessingCode {
  return (tcmProcessingCodes as readonly string[]).includes(value);
}

export function parseTcmProcessingCode(
  value: unknown,
): TcmProcessingCode | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return isTcmProcessingCode(trimmed) ? trimmed : null;
}
