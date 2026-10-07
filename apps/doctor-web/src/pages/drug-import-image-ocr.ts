const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
import workerUrl from "tesseract.js/dist/worker.min.js?url";
import coreUrl from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import type { Worker } from "tesseract.js";

export interface DrugImportOcrResult {
  text: string;
  confidence: number;
}

export async function sha256ImportFile(file: File): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await file.arrayBuffer(),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** Runs OCR in the browser; the image itself is never sent to Integration. */
export async function recognizeDrugImportImage(
  file: File,
  onProgress?: (message: string) => void,
): Promise<DrugImportOcrResult> {
  if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
    throw new Error("请上传 JPG、PNG 或 WebP 图片");
  }
  if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
    throw new Error("图片大小须在 8 MB 以内，且不能为空");
  }

  const controller = new AbortController();
  let worker: Worker | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const expiration = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      reject(
        new Error("图片识别超时，请重拍清晰照片或手动录入；已有资料不会丢失。"),
      );
    }, 120_000);
  });
  const recognition = (async () => {
    onProgress?.("正在准备中文识别模型…");
    const { createWorker } = await import("tesseract.js");
    worker = await createWorker(["chi_sim", "eng"], 1, {
      workerPath: new URL(workerUrl, window.location.href).href,
      corePath: new URL(coreUrl, window.location.href).href,
      workerBlobURL: false,
      langPath: new URL(
        `${import.meta.env.BASE_URL}drug-import-ocr/v1`,
        window.location.href,
      ).href,
      cachePath: "clinic-drug-import-ocr-v1",
      logger: (event) => {
        if (controller.signal.aborted) return;
        if (event.status === "recognizing text") {
          onProgress?.(`正在识别图片 ${Math.round(event.progress * 100)}%`);
        } else if (event.status === "loading language traineddata") {
          onProgress?.("正在准备中文识别模型…");
        }
      },
    });
    if (controller.signal.aborted) {
      await worker.terminate();
      throw new Error("图片识别已超时，请重试。");
    }
    const { data } = await worker.recognize(file);
    const text = data.text.trim();
    if (!text) throw new Error("未识别出文字，请换清晰照片或手动录入");
    return { text, confidence: data.confidence };
  })();
  try {
    return await Promise.race([recognition, expiration]);
  } finally {
    clearTimeout(timeout);
    controller.abort();
    if (worker) await worker.terminate();
  }
}
