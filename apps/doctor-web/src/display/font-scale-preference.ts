import {
  applyFontScale,
  FONT_SCALE_TOKENS,
  isFontScaleId,
} from "@ai-clinic/design-tokens/font-scale";

export const GUEST_FONT_SCALE_STORAGE_KEY = "ai-clinic.display.font-scale";

export type FontScaleId = "standard" | "large" | "extra-large";

export const FONT_SCALE_OPTIONS = [
  FONT_SCALE_TOKENS.standard,
  FONT_SCALE_TOKENS.large,
  FONT_SCALE_TOKENS["extra-large"],
] as const;

const FONT_SCALE_ORDER: readonly FontScaleId[] = [
  "standard",
  "large",
  "extra-large",
];

export function stepFontScale(
  current: FontScaleId,
  direction: 1 | -1,
): FontScaleId {
  const index = FONT_SCALE_ORDER.indexOf(current);
  const next = index + direction;
  if (next < 0 || next >= FONT_SCALE_ORDER.length) {
    return current;
  }
  return FONT_SCALE_ORDER[next] ?? current;
}

export function readGuestFontScale(
  storage: Pick<Storage, "getItem"> | null = defaultStorage(),
): FontScaleId {
  const raw = storage?.getItem(GUEST_FONT_SCALE_STORAGE_KEY);
  return isFontScaleId(raw) ? raw : "standard";
}

export function writeGuestFontScale(
  scaleId: FontScaleId,
  storage: Pick<Storage, "setItem"> | null = defaultStorage(),
): void {
  storage?.setItem(GUEST_FONT_SCALE_STORAGE_KEY, scaleId);
}

export function applyDocumentFontScale(scaleId: FontScaleId): void {
  applyFontScale(document.documentElement, scaleId);
}

export function applyGuestFontScale(): FontScaleId {
  const scaleId = readGuestFontScale();
  applyDocumentFontScale(scaleId);
  return scaleId;
}

function defaultStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
