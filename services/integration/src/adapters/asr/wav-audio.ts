const PCM_WAV_HEADER_BYTES = 44;

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

export function encodePcm16MonoWav(
  samples: Float32Array,
  sampleRate: number,
): Uint8Array {
  const dataSize = samples.length * 2;
  const bytes = new Uint8Array(PCM_WAV_HEADER_BYTES + dataSize);
  const view = new DataView(bytes.buffer);
  const byteRate = sampleRate * 2;
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, 36 + dataSize, true);
  bytes.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20], 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  bytes.set([0x64, 0x61, 0x74, 0x61], 36);
  view.setUint32(40, dataSize, true);
  let offset = PCM_WAV_HEADER_BYTES;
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

export function wavDurationMs(bytes: Uint8Array): number | undefined {
  if (bytes.length < PCM_WAV_HEADER_BYTES) return undefined;
  if (readAscii(bytes, 0, 4) !== "RIFF" || readAscii(bytes, 8, 4) !== "WAVE") {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataBytes = 0;
  while (offset + 8 <= bytes.length) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const payload = offset + 8;
    if (chunkId === "fmt " && chunkSize >= 16 && payload + 16 <= bytes.length) {
      channels = view.getUint16(payload + 2, true);
      sampleRate = view.getUint32(payload + 4, true);
      bitsPerSample = view.getUint16(payload + 14, true);
    } else if (chunkId === "data") {
      dataBytes = Math.min(chunkSize, bytes.length - payload);
      break;
    }
    offset = payload + chunkSize + (chunkSize % 2);
  }
  if (!channels || !sampleRate || !bitsPerSample || !dataBytes) {
    return undefined;
  }
  const durationMs = Math.round(
    (dataBytes * 8 * 1000) / (sampleRate * channels * bitsPerSample),
  );
  return durationMs > 0 ? durationMs : undefined;
}

function pcm16MonoData(bytes: Uint8Array): Uint8Array | undefined {
  if (bytes.length < PCM_WAV_HEADER_BYTES) return undefined;
  if (readAscii(bytes, 0, 4) !== "RIFF" || readAscii(bytes, 8, 4) !== "WAVE") {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let validFormat = false;
  while (offset + 8 <= bytes.length) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const payload = offset + 8;
    if (chunkId === "fmt " && chunkSize >= 16 && payload + 16 <= bytes.length) {
      validFormat =
        view.getUint16(payload, true) === 1 &&
        view.getUint16(payload + 2, true) === 1 &&
        view.getUint32(payload + 4, true) === 16_000 &&
        view.getUint16(payload + 14, true) === 16;
    } else if (chunkId === "data") {
      if (
        !validFormat ||
        chunkSize === 0 ||
        payload + chunkSize > bytes.length
      ) {
        return undefined;
      }
      return bytes.slice(payload, payload + chunkSize);
    }
    offset = payload + chunkSize + (chunkSize % 2);
  }
  return undefined;
}

export function concatenatePcm16MonoWav(
  chunks: readonly Uint8Array[],
): Uint8Array {
  const payloads = chunks.map(pcm16MonoData);
  if (payloads.length === 0 || payloads.some((payload) => !payload)) {
    throw new Error("CAPTURE_AUDIO_INCOMPLETE");
  }
  const dataSize = payloads.reduce(
    (total, payload) => total + payload!.byteLength,
    0,
  );
  const bytes = new Uint8Array(PCM_WAV_HEADER_BYTES + dataSize);
  const view = new DataView(bytes.buffer);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, 36 + dataSize, true);
  bytes.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20], 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16_000, true);
  view.setUint32(28, 32_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  bytes.set([0x64, 0x61, 0x74, 0x61], 36);
  view.setUint32(40, dataSize, true);
  let offset = PCM_WAV_HEADER_BYTES;
  for (const payload of payloads) {
    bytes.set(payload!, offset);
    offset += payload!.byteLength;
  }
  return bytes;
}
