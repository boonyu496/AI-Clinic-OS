export const fontSizePreferenceIds = [
  "STANDARD",
  "LARGE",
  "EXTRA_LARGE",
] as const;

export type FontSizePreference = (typeof fontSizePreferenceIds)[number];

export const fontSizeProfiles: Record<
  FontSizePreference,
  { bodyPx: 14 | 16 | 18 }
> = {
  STANDARD: { bodyPx: 14 },
  LARGE: { bodyPx: 16 },
  EXTRA_LARGE: { bodyPx: 18 },
};

export function fontSizeProfile(fontSize: FontSizePreference): {
  fontSize: FontSizePreference;
  bodyPx: 14 | 16 | 18;
} {
  return { fontSize, bodyPx: fontSizeProfiles[fontSize].bodyPx };
}
