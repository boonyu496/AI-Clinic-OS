const TARGET_SAMPLE_RATE = 16_000;

export function resampleToMono(
  channels: Float32Array[],
  sourceRate: number,
  targetRate: number = TARGET_SAMPLE_RATE,
): Float32Array {
  const frameCount = channels[0]?.length ?? 0;
  const mixed = new Float32Array(frameCount);
  const channelCount = Math.max(channels.length, 1);
  for (let index = 0; index < frameCount; index += 1) {
    let sum = 0;
    for (const channel of channels) {
      sum += channel[index] ?? 0;
    }
    mixed[index] = sum / channelCount;
  }
  if (sourceRate === targetRate || frameCount === 0) return mixed;
  const targetLength = Math.max(
    1,
    Math.round((frameCount * targetRate) / sourceRate),
  );
  const resampled = new Float32Array(targetLength);
  const ratio = (frameCount - 1) / Math.max(targetLength - 1, 1);
  for (let index = 0; index < targetLength; index += 1) {
    const position = index * ratio;
    const left = Math.floor(position);
    const right = Math.min(left + 1, frameCount - 1);
    const fraction = position - left;
    resampled[index] =
      (mixed[left] ?? 0) * (1 - fraction) + (mixed[right] ?? 0) * fraction;
  }
  return resampled;
}

export function encodePcm16MonoWav(
  samples: Float32Array,
  sampleRate: number = TARGET_SAMPLE_RATE,
): Uint8Array {
  const dataSize = samples.length * 2;
  const bytes = new Uint8Array(44 + dataSize);
  const view = new DataView(bytes.buffer);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, 36 + dataSize, true);
  bytes.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20], 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  bytes.set([0x64, 0x61, 0x74, 0x61], 36);
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index] ?? 0));
    view.setInt16(
      offset,
      sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff),
      true,
    );
    offset += 2;
  }
  return bytes;
}

export async function convertBrowserAudioToWav(blob: Blob): Promise<{
  blob: Blob;
  durationMs: number;
}> {
  if (typeof AudioContext === "undefined") {
    throw new Error("浏览器无法把录音转成可转写音频，请继续手工病历。");
  }
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const channels = Array.from(
      { length: decoded.numberOfChannels },
      (_, index) => decoded.getChannelData(index),
    );
    const samples = resampleToMono(
      channels,
      decoded.sampleRate,
      TARGET_SAMPLE_RATE,
    );
    const wav = encodePcm16MonoWav(samples, TARGET_SAMPLE_RATE);
    return {
      blob: new Blob([wav.buffer as ArrayBuffer], { type: "audio/wav" }),
      durationMs: Math.max(
        1_000,
        Math.round((samples.length / TARGET_SAMPLE_RATE) * 1_000),
      ),
    };
  } finally {
    await context.close();
  }
}
