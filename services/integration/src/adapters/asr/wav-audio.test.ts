import { describe, expect, it } from "vitest";
import { encodePcm16MonoWav, wavDurationMs } from "./wav-audio.js";

describe("WAV audio helpers", () => {
  it("round-trips 16 kHz mono PCM duration from the header", () => {
    const samples = new Float32Array(32_000);
    const wav = encodePcm16MonoWav(samples, 16_000);
    expect(wavDurationMs(wav)).toBe(2_000);
  });

  it("returns undefined for a non-WAV buffer", () => {
    expect(wavDurationMs(new Uint8Array([1, 2, 3, 4]))).toBeUndefined();
  });
});
