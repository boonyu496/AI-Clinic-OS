import { describe, expect, it } from "vitest";

function luminance(hex: string): number {
  const channels = hex
    .match(/\w\w/gu)
    ?.map((channel) => Number.parseInt(channel, 16) / 255)
    .map((channel) =>
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    );
  if (!channels || channels.length !== 3) throw new Error("Invalid color");
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrast(foreground: string, background: string): number {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

describe("doctor-web WCAG AA text contrast", () => {
  it.each([
    ["secondary text on surface", "526067", "ffffff"],
    ["primary accent text on surface", "176b6d", "ffffff"],
    ["danger text on danger background", "b43a3a", "fbeaea"],
    ["success text on success background", "1f7a4d", "e8f5ee"],
    ["info text on info background", "356ea8", "eaf2fb"],
    ["warning status text on warning background", "172126", "fff5df"],
  ])("keeps %s at or above 4.5:1", (_label, foreground, background) => {
    expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });
});
