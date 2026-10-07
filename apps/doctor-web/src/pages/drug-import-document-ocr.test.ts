import { beforeEach, describe, expect, it, vi } from "vitest";
import { recognizeDrugImportDocuments } from "./drug-import-document-ocr";
import {
  recognizeDrugImportImage,
  sha256ImportFile,
} from "./drug-import-image-ocr";

vi.mock("./drug-import-image-ocr", () => ({
  recognizeDrugImportImage: vi.fn(),
  sha256ImportFile: vi.fn(),
}));

describe("document recognition orchestration (OCR mocked, not PDF integration)", () => {
  beforeEach(() => vi.resetAllMocks());

  it("retains page order, lowest confidence and original-file identity", async () => {
    const files = [
      new File(["one"], "one.png", { type: "image/png" }),
      new File(["two"], "two.png", { type: "image/png" }),
    ];
    vi.mocked(recognizeDrugImportImage)
      .mockResolvedValueOnce({ text: "first", confidence: 0.9 })
      .mockResolvedValueOnce({ text: "second", confidence: 0.4 });
    vi.mocked(sha256ImportFile)
      .mockResolvedValueOnce("hash-one")
      .mockResolvedValueOnce("hash-two")
      .mockResolvedValueOnce("combined-hash");
    const result = await recognizeDrugImportDocuments(files);
    expect(result).toMatchObject({
      text: "first\n\nsecond",
      confidence: 0.4,
      photos: files,
      sourceHash: "combined-hash",
    });
    expect(
      vi.mocked(recognizeDrugImportImage).mock.calls.map(([file]) => file.name),
    ).toEqual(["one.png", "two.png"]);
  });

  it("does not silently omit a failed page", async () => {
    vi.mocked(recognizeDrugImportImage)
      .mockResolvedValueOnce({ text: "first", confidence: 0.9 })
      .mockRejectedValueOnce(new Error("Unreadable page"));
    const file = new File(["image"], "page.png", { type: "image/png" });
    await expect(recognizeDrugImportDocuments([file, file])).rejects.toThrow(
      "Unreadable page",
    );
    expect(sha256ImportFile).not.toHaveBeenCalled();
  });

  it("rejects empty, excessive or unsupported inputs before recognition", async () => {
    const file = new File(["image"], "page.png", { type: "image/png" });
    await expect(recognizeDrugImportDocuments([])).rejects.toThrow("最多");
    await expect(
      recognizeDrugImportDocuments(Array.from({ length: 11 }, () => file)),
    ).rejects.toThrow("最多");
    await expect(
      recognizeDrugImportDocuments([
        new File([], "empty.png", { type: "image/png" }),
      ]),
    ).rejects.toThrow("最多");
    await expect(
      recognizeDrugImportDocuments([
        new File(["script"], "file.html", { type: "text/html" }),
      ]),
    ).rejects.toThrow("请选择");
    expect(recognizeDrugImportImage).not.toHaveBeenCalled();
  });
});
