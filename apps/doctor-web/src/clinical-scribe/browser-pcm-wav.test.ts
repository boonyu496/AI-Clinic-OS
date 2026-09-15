import { describe, expect, it } from "vitest";
import { encodePcm16MonoWav, resampleToMono } from "./browser-pcm-wav";

describe("browser PCM WAV encoder", () => {
  it("encodes 16 kHz mono PCM with a RIFF header", () => {
    const samples = new Float32Array(1_600);
    samples[0] = 0.5;
    samples[1] = -0.5;
    const wav = encodePcm16MonoWav(samples, 16_000);
    const header = String.fromCharCode(...wav.subarray(0, 4));
    const format = String.fromCharCode(...wav.subarray(8, 12));
    expect(header).toBe("RIFF");
    expect(format).toBe("WAVE");
    expect(wav.byteLength).toBe(44 + samples.length * 2);
  });

  it("mixes stereo frames to mono before resampling", () => {
    const left = new Float32Array([1, 0.5]);
    const right = new Float32Array([-1, 0.5]);
    expect(Array.from(resampleToMono([left, right], 16_000, 16_000))).toEqual([
      0, 0.5,
    ]);
  });
});
