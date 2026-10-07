import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  recognizeDrugImportImage,
  sha256ImportFile,
} from "./drug-import-image-ocr";

export interface DrugDocumentRecognition {
  text: string;
  confidence: number;
  photos: File[];
  sourceHash: string;
  sourceName: string;
}

/** Documents stay in this browser. No scripts, attachments or remote URLs are executed. */
export async function recognizeDrugImportDocuments(
  files: File[],
  progress?: (message: string) => void,
): Promise<DrugDocumentRecognition> {
  if (
    !files.length ||
    files.length > 10 ||
    files.some((file) => !file.size || file.size > 8 * 1024 * 1024) ||
    files.reduce((sum, file) => sum + file.size, 0) > 24 * 1024 * 1024
  )
    throw new Error(
      "每次最多选择10份照片或PDF，单份不超过8 MB，总计不超过24 MB。",
    );
  const photos: File[] = [];
  for (const file of files) {
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      progress?.("正在读取清单PDF…");
      const pdf = await import("pdfjs-dist");
      pdf.GlobalWorkerOptions.workerSrc = new URL(
        pdfWorkerUrl,
        window.location.href,
      ).href;
      const task = pdf.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        useSystemFonts: true,
        useWasm: false,
        disableFontFace: true,
      });
      task.onPassword = () => {
        void task.destroy();
      };
      const timeout = setTimeout(() => {
        void task.destroy();
      }, 30_000);
      try {
        const document = await task.promise;
        if (photos.length + document.numPages > 10)
          throw new Error("一次最多识别10页，请分批选择清单。");
        for (
          let pageNumber = 1;
          pageNumber <= document.numPages;
          pageNumber++
        ) {
          const page = await document.getPage(pageNumber);
          const original = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({
            scale: Math.min(
              2,
              1600 / Math.max(original.width, original.height),
            ),
          });
          if (
            !Number.isFinite(viewport.width * viewport.height) ||
            viewport.width * viewport.height > 3_000_000
          )
            throw new Error("PDF页面尺寸异常，请另存清晰图片。");
          const canvas = documentCanvas(viewport.width, viewport.height);
          try {
            await page.render({
              canvas,
              viewport,
              annotationMode: pdf.AnnotationMode.DISABLE,
            }).promise;
            const blob = await new Promise<Blob>((resolve, reject) =>
              canvas.toBlob(
                (value) =>
                  value ? resolve(value) : reject(new Error("PDF页面读取失败")),
                "image/png",
              ),
            );
            photos.push(
              new File([blob], `${file.name}-第${pageNumber}页.png`, {
                type: "image/png",
              }),
            );
          } finally {
            canvas.width = 0;
            canvas.height = 0;
            page.cleanup();
          }
        }
      } catch {
        throw new Error(
          "PDF未能读取，可能加密、损坏或超过限制；请提供未加密清单或清晰照片，已有资料不会丢失。",
        );
      } finally {
        clearTimeout(timeout);
        await task.destroy();
      }
    } else {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
        throw new Error("请选择JPG、PNG、WebP照片或PDF清单。");
      photos.push(file);
    }
    if (photos.length > 10)
      throw new Error("一次最多识别10页，请分批选择清单。");
  }
  const results = [];
  for (let index = 0; index < photos.length; index++)
    results.push(
      await recognizeDrugImportImage(photos[index]!, (message) =>
        progress?.(`第${index + 1}/${photos.length}页：${message}`),
      ),
    );
  const text = results.map((result) => result.text).join("\n\n");
  if (text.length > 512_000)
    throw new Error("识别内容太长，请按清单分批导入。");
  const hashes = await Promise.all(files.map(sha256ImportFile));
  return {
    text,
    confidence: Math.min(...results.map((result) => result.confidence)),
    photos,
    sourceHash:
      hashes.length === 1
        ? hashes[0]!
        : await sha256ImportFile(
            new File([JSON.stringify(hashes)], "source-hashes.json"),
          ),
    sourceName:
      files.length === 1
        ? files[0]!.name
        : `${files[0]!.name}等${files.length}份清单`,
  };
}

function documentCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = window.document.createElement("canvas");
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  return canvas;
}
