declare module "@ai-clinic/design-tokens/font-scale" {
  export const FONT_SCALE_IDS: readonly ["standard", "large", "extra-large"];

  export interface FontScaleToken {
    readonly id: "standard" | "large" | "extra-large";
    readonly label: string;
    readonly baseFontSizePx: number;
    readonly factor: string;
  }

  export const FONT_SCALE_TOKENS: {
    readonly standard: FontScaleToken;
    readonly large: FontScaleToken;
    readonly "extra-large": FontScaleToken;
  };

  export function isFontScaleId(
    value: unknown,
  ): value is "standard" | "large" | "extra-large";

  export function applyFontScale(element: HTMLElement, scaleId: string): void;
}
