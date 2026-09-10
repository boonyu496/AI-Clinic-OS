export const FONT_SCALE_IDS = Object.freeze([
  "standard",
  "large",
  "extra-large",
]);

export const FONT_SCALE_TOKENS = Object.freeze({
  standard: Object.freeze({
    id: "standard",
    label: "标准",
    baseFontSizePx: 16,
    factor: "1",
  }),
  large: Object.freeze({
    id: "large",
    label: "大号",
    baseFontSizePx: 19,
    factor: "1.1875",
  }),
  "extra-large": Object.freeze({
    id: "extra-large",
    label: "特大号",
    baseFontSizePx: 22,
    factor: "1.375",
  }),
});

export function isFontScaleId(value) {
  return Object.hasOwn(FONT_SCALE_TOKENS, value);
}

export function applyFontScale(element, scaleId) {
  const token = FONT_SCALE_TOKENS[scaleId];
  if (!token) {
    throw new Error("UNKNOWN_FONT_SCALE");
  }
  element.dataset.fontScale = token.id;
  element.style.setProperty("--font-scale", token.factor);
}
