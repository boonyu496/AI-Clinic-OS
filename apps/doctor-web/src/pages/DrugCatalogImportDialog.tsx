import { recognizeDrugImportDocuments } from "./drug-import-document-ocr";
import { useState, useRef, useEffect } from "react";
import { Button, StatusBadge } from "@ai-clinic/ui";
import {
  importDrugCatalogDraft,
  confirmDrugCatalogImport,
  type DrugCatalogImportDraftRow,
  type DrugCatalogItem,
  type IntakeLayoutDetectionResult,
} from "../api/clinic-api";
import { useFocusTrap } from "../useFocusTrap";
import { errorMessage } from "../workspace/ui-helpers";

import {
  readDrugImportSheets,
  suggestDrugImportSheetIndex,
  type DrugImportSheet,
} from "./drug-import-spreadsheet";

export interface DrugCatalogImportDialogProps {
  open: boolean;
  onClose: () => void;
  onImported: (items: DrugCatalogItem[]) => void;
}

export function DrugCatalogImportDialog({
  open,
  onClose,
  onImported,
}: DrugCatalogImportDialogProps) {
  const [importType, setImportType] = useState<"SPREADSHEET" | "OCR_IMAGE">(
    "SPREADSHEET",
  );
  const [content, setContent] = useState("");
  const [matrix, setMatrix] = useState<string[][] | null>(null);
  const [sheets, setSheets] = useState<DrugImportSheet[]>([]);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState(0);
  const [fileName, setFileName] = useState("");
  const [sourcePhoto, setSourcePhoto] = useState<File>();
  const [sourcePhotos, setSourcePhotos] = useState<File[]>([]);
  const [photoUrl, setPhotoUrl] = useState<string>();
  useEffect(() => {
    if (!sourcePhoto) {
      setPhotoUrl(undefined);
      return;
    }
    const url = URL.createObjectURL(sourcePhoto);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [sourcePhoto]);
  const [layout, setLayout] = useState<IntakeLayoutDetectionResult | null>(
    null,
  );
  const [parsing, setParsing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string>();
  const [draftRows, setDraftRows] = useState<DrugCatalogImportDraftRow[]>([]);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(
    new Set(),
  );
  const [humanConfirmed, setHumanConfirmed] = useState(false);
  const [step, setStep] = useState<"INPUT" | "PREVIEW" | "SUCCESS">("INPUT");
  const [resultCount, setResultCount] = useState(0);
  const [existingCount, setExistingCount] = useState(0);
  const [recognizing, setRecognizing] = useState(false);
  const [ocrProgress, setOcrProgress] = useState("");
  const [ocrConfidence, setOcrConfidence] = useState<number>();
  const [customMapping, setCustomMapping] = useState<Record<string, number>>(
    {},
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap({
    active: open,
    onEscape: onClose,
  });

  if (!open) return null;
  const eligibleCount = draftRows.filter(
    (row) => row.status !== "INVALID",
  ).length;
  const invalidCount = draftRows.length - eligibleCount;

  async function handleParse(mappingOverride = customMapping) {
    if (!matrix && !content.trim()) {
      setError("请输入或上传需要导入的内容");
      return;
    }
    setParsing(true);
    setError(undefined);
    try {
      const res = await importDrugCatalogDraft(
        importType,
        matrix ? undefined : content,
        matrix ?? undefined,
        Object.keys(mappingOverride).length > 0 ? mappingOverride : undefined,
      );
      setDraftRows(res.rows);
      setLayout(res.layout ?? null);
      if (res.layout) {
        setCustomMapping({
          ...Object.fromEntries(
            Object.entries(res.layout.fieldIndices).filter(
              (entry): entry is [string, number] => entry[1] !== undefined,
            ),
          ),
          ...mappingOverride,
        });
      }
      const allValid = new Set<number>();
      res.rows.forEach((r, idx) => {
        if (importType === "SPREADSHEET" && r.status !== "INVALID") {
          allValid.add(idx);
        }
      });
      setSelectedIndices(allValid);
      setHumanConfirmed(false);
      setStep("PREVIEW");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setParsing(false);
    }
  }

  async function handleConfirm() {
    if (!humanConfirmed) {
      setError("请勾选人工核实确认声明");
      return;
    }
    const chosenRows = draftRows.filter((_, idx) => selectedIndices.has(idx));
    if (chosenRows.length === 0) {
      setError("未选择任何待导入行");
      return;
    }

    setConfirming(true);
    setError(undefined);
    try {
      const res = await confirmDrugCatalogImport(chosenRows);
      setResultCount(res.createdCount);
      setExistingCount(res.existingCount ?? 0);
      if (res.failedRows?.length) {
        setError(
          `已创建 ${res.createdCount} 行，已有 ${res.existingCount ?? 0} 行。未完成：${res.failedRows
            .slice(0, 20)
            .map((row) => `第 ${row.rowNumber} 行 ${row.message}`)
            .join("；")}`,
        );
        const failed = new Set(res.failedRows.map((row) => row.rowNumber));
        setSelectedIndices(
          new Set(
            draftRows.flatMap((row, index) =>
              failed.has(row.rowNumber) ? [index] : [],
            ),
          ),
        );
        setHumanConfirmed(false);
        onImported(res.items);
        return;
      }
      setStep("SUCCESS");
      onImported(res.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setConfirming(false);
    }
  }

  function toggleRow(idx: number) {
    setHumanConfirmed(false);
    const next = new Set(selectedIndices);
    if (next.has(idx)) {
      next.delete(idx);
    } else {
      next.add(idx);
    }
    setSelectedIndices(next);
  }

  function updateName(idx: number, name: string) {
    setHumanConfirmed(false);
    setDraftRows((rows) =>
      rows.map((row, rowIdx) => {
        if (rowIdx !== idx) return row;
        const errors = row.errors.filter(
          (message) => message !== "药品名称不能为空",
        );
        if (!name.trim()) errors.push("药品名称不能为空");
        return {
          ...row,
          name,
          // A generated code describes the old name. Never keep it after a correction.
          erpItemCode: row.name === name ? (row.erpItemCode ?? "") : "",
          errors,
          status: errors.length > 0 ? "INVALID" : "VALID",
        };
      }),
    );
    if (!name.trim()) {
      setSelectedIndices((current) => {
        const next = new Set(current);
        next.delete(idx);
        return next;
      });
    }
  }

  function updateSpecification(idx: number, specification: string) {
    setHumanConfirmed(false);
    setDraftRows((rows) =>
      rows.map((row, rowIdx) =>
        rowIdx === idx
          ? {
              ...row,
              specification,
              erpItemCode:
                row.specification === specification
                  ? (row.erpItemCode ?? "")
                  : "",
            }
          : row,
      ),
    );
  }

  async function handleImageRead(files: File[]) {
    setRecognizing(true);
    setError(undefined);
    setOcrProgress("正在准备图片识别…");
    try {
      const result = await recognizeDrugImportDocuments(files, setOcrProgress);
      setSourcePhotos(result.photos);
      setSourcePhoto(result.photos[0]);
      setContent(result.text);
      setMatrix(null);
      setSheets([]);
      setFileName(result.sourceName);
      setOcrConfidence(result.confidence);
      setOcrProgress("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRecognizing(false);
    }
  }

  function updateBaseStockUnit(idx: number, unit: string) {
    setHumanConfirmed(false);
    setDraftRows((rows) =>
      rows.map((row, rowIdx) => {
        if (rowIdx !== idx) return row;
        const errors = row.errors.filter(
          (message) => message !== "单位不能为空",
        );
        if (!unit.trim()) errors.push("单位不能为空");
        return {
          ...row,
          baseStockUnit: unit,
          errors,
          status: errors.length > 0 ? "INVALID" : "VALID",
        };
      }),
    );
    setSelectedIndices((current) => {
      const next = new Set(current);
      if (
        unit.trim() &&
        draftRows[idx]?.errors.every((message) => message === "单位不能为空")
      )
        next.add(idx);
      else if (!unit.trim()) next.delete(idx);
      return next;
    });
  }

  function updateShelfLocation(idx: number, loc: string) {
    setDraftRows((rows) =>
      rows.map((row, rowIdx) =>
        rowIdx === idx ? { ...row, shelfLocation: loc.trim() || null } : row,
      ),
    );
  }

  async function handleFileRead(file: File) {
    setError(undefined);
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".pdf")) {
      setImportType("OCR_IMAGE");
      await handleImageRead([file]);
      return;
    }
    if (
      lower.endsWith(".xlsx") ||
      lower.endsWith(".xls") ||
      lower.endsWith(".csv")
    ) {
      try {
        const available = await readDrugImportSheets(file);
        const suggested = suggestDrugImportSheetIndex(available);
        setFileName(file.name);
        setSourcePhoto(undefined);
        setSourcePhotos([]);
        setSheets(available);
        setSelectedSheetIndex(suggested);
        setMatrix(available[suggested]!.matrix);
        setImportType("SPREADSHEET");
      } catch (err) {
        setError(`读取表格失败: ${errorMessage(err)}`);
      }
    } else if (/\.txt$/i.test(file.name) && file.size <= 8 * 1024 * 1024) {
      try {
        const text = await file.text();
        setFileName(file.name);
        setSourcePhoto(undefined);
        setSourcePhotos([]);
        setMatrix(null);
        setSheets([]);
        setContent(text);
      } catch (err) {
        setError(`读取文件失败: ${errorMessage(err)}`);
      }
    } else setError("请选择 Excel、CSV、TXT；照片或PDF请使用拍照识别入口。");
  }

  return (
    <div
      aria-labelledby="import-drug-dialog-title"
      aria-modal="true"
      className="dialog-backdrop"
      ref={containerRef}
      role="dialog"
      tabIndex={-1}
    >
      <section className="dialog-card drug-catalog-import-dialog">
        <header className="dialog-header drug-catalog-import-dialog__header">
          <div>
            <p className="eyebrow">多格式自适应批量建档</p>
            <h2 id="import-drug-dialog-title">表格或照片导入药品资料</h2>
          </div>
          <Button aria-label="关闭导入" onClick={onClose} variant="quiet">
            关闭
          </Button>
        </header>

        <div className="drug-catalog-import-dialog__body">
          {error && (
            <div
              className="drug-catalog-error"
              role="alert"
              style={{ marginBottom: "1rem" }}
            >
              <strong>操作遇到问题</strong>
              <span>{error}</span>
            </div>
          )}

          {photoUrl && (
            <details>
              <summary>查看原清单照片</summary>
              {sourcePhotos.length > 1 && (
                <label>
                  清单页
                  <select
                    aria-label="选择原清单页"
                    value={sourcePhotos.indexOf(sourcePhoto!)}
                    onChange={(event) =>
                      setSourcePhoto(sourcePhotos[Number(event.target.value)])
                    }
                  >
                    {sourcePhotos.map((file, index) => (
                      <option key={index} value={index}>
                        第{index + 1}页：{file.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <a href={photoUrl} target="_blank" rel="noreferrer">
                放大原图
              </a>
              <img
                src={photoUrl}
                alt="本次导入的原清单照片"
                style={{
                  maxWidth: "100%",
                  maxHeight: 400,
                  objectFit: "contain",
                }}
              />
            </details>
          )}
          {step === "INPUT" && (
            <div>
              <div
                style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}
              >
                <Button
                  variant={
                    importType === "SPREADSHEET" ? "primary" : "secondary"
                  }
                  onClick={() => {
                    setImportType("SPREADSHEET");
                    setContent("");
                    setMatrix(null);
                    setSheets([]);
                    setCustomMapping({});
                  }}
                >
                  表格文件 (.xlsx / .xls / .csv)
                </Button>
                <Button
                  variant={importType === "OCR_IMAGE" ? "primary" : "secondary"}
                  onClick={() => {
                    setImportType("OCR_IMAGE");
                    setContent("");
                    setMatrix(null);
                    setSheets([]);
                    setCustomMapping({});
                  }}
                >
                  拍照识别 / 粘贴文本
                </Button>
              </div>

              <div style={{ marginBottom: "1rem" }}>
                {importType === "SPREADSHEET" ? (
                  <div>
                    <p
                      style={{
                        fontSize: "0.875rem",
                        color: "var(--clinic-color-text-secondary, #64748b)",
                      }}
                    >
                      支持 Excel (.xlsx, .xls) 或 CSV
                      文件，系统自适应识别药品名称、规格、单位、货位等字段：
                    </p>
                    <div style={{ margin: "0.5rem 0" }}>
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv,.txt"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleFileRead(file);
                        }}
                      />
                      {fileName && (
                        <span
                          style={{
                            marginLeft: "0.75rem",
                            fontSize: "0.8125rem",
                            color: "#166534",
                            fontWeight: 600,
                          }}
                        >
                          ✓ 已载入：{fileName}
                        </span>
                      )}
                      {sheets.length > 1 && (
                        <label
                          style={{ display: "block", marginTop: "0.5rem" }}
                        >
                          选择含药品数据的工作表
                          <select
                            value={selectedSheetIndex}
                            onChange={(event) => {
                              const index = Number(event.target.value);
                              setSelectedSheetIndex(index);
                              setMatrix(sheets[index]!.matrix);
                              setCustomMapping({});
                            }}
                          >
                            {sheets.map((sheet, index) => (
                              <option key={sheet.name} value={index}>
                                {sheet.name}（{sheet.matrix.length} 行）
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  </div>
                ) : (
                  <div style={{ marginBottom: "0.75rem" }}>
                    <input
                      aria-label="选择药品清单照片"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      multiple
                      disabled={recognizing}
                      onChange={(event) => {
                        const files = Array.from(event.target.files ?? []);
                        if (files.length) void handleImageRead(files);
                      }}
                    />
                    <p style={{ fontSize: "0.8125rem" }}>
                      可一次选择多张照片或PDF（最多10页），本机识别，识别文字可在下方修改；模糊内容请对照原单核实。
                    </p>
                    {ocrProgress && <p role="status">{ocrProgress}</p>}
                    {ocrConfidence !== undefined && ocrConfidence < 70 && (
                      <p role="alert">照片文字较模糊，请逐行核对或重拍。</p>
                    )}
                  </div>
                )}

                <textarea
                  rows={10}
                  style={{
                    width: "100%",
                    fontFamily: "monospace",
                    fontSize: "0.875rem",
                    padding: "0.5rem",
                    boxSizing: "border-box",
                  }}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={
                    importType === "SPREADSHEET"
                      ? "药品名称,规格,剂型,包装单位,摆放货位\n阿莫西林胶囊,0.25g*24粒,胶囊剂,盒,A柜-1层\n布洛芬缓释胶囊,0.3g*20粒,胶囊剂,盒,B柜-2层"
                      : "1. 阿莫西林胶囊 0.25g*24粒 胶囊剂 包装:盒 货位:A柜-1层\n2. 布洛芬缓释胶囊 0.3g*20粒 包装:盒 货位:B柜-2层"
                  }
                />
              </div>
            </div>
          )}

          {step === "PREVIEW" && (
            <div>
              {layout && (
                <div
                  style={{
                    background: "#f0fdf4",
                    border: "1px solid #bbf7d0",
                    borderRadius: 6,
                    padding: "0.75rem 1rem",
                    marginBottom: "1rem",
                    fontSize: "0.875rem",
                    color: "#166534",
                  }}
                >
                  <strong>表格列识别结果：</strong>
                  <span>
                    成功提取 <strong>{draftRows.length}</strong> 行药品数据。
                    {layout.ignoredColumns.length > 0 && (
                      <span>
                        已自动识别并过滤{" "}
                        <strong>{layout.ignoredColumns.length}</strong>{" "}
                        列非目录数据。
                      </span>
                    )}
                  </span>
                </div>
              )}
              {layout && layout.headers.length > 0 && (
                <details style={{ marginBottom: "0.75rem" }}>
                  <summary>列识别不对？点此调整</summary>
                  <p style={{ fontSize: "0.8125rem" }}>
                    {layout.headerRowIndex < 0
                      ? "未找到表头，首行已保留。请选择对应列。"
                      : `识别第 ${layout.headerRowIndex + 1} 行为表头。`}
                  </p>
                  <div
                    style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}
                  >
                    {(
                      [
                        ["drugName", "药品名称"],
                        ["specification", "规格"],
                        ["uom", "单位"],
                        ["erpItemCode", "原商品编码"],
                        ["shelfLocation", "货位"],
                      ] as const
                    ).map(([field, label]) => (
                      <label key={field} style={{ fontSize: "0.8125rem" }}>
                        {label}
                        <select
                          value={customMapping[field] ?? -1}
                          onChange={(event) => {
                            const updated = {
                              ...customMapping,
                              [field]: Number(event.target.value),
                            };
                            setCustomMapping(updated);
                            void handleParse(updated);
                          }}
                        >
                          <option value={-1}>未映射</option>
                          {layout.headers.map((header, index) => (
                            <option key={index} value={index}>
                              {index + 1}. {header}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </details>
              )}
              <p style={{ fontSize: "0.875rem", marginBottom: "0.75rem" }}>
                共提取 <strong>{draftRows.length}</strong> 行；可选{" "}
                <strong>{eligibleCount}</strong> 行，已选{" "}
                <strong>{selectedIndices.size}</strong> 行。
                {invalidCount > 0 && (
                  <>另有 {invalidCount} 行需补齐字段，见表内红色原因。</>
                )}
                请逐行核对，未勾选行不会写入目录。
              </p>
              <p style={{ fontSize: "0.8125rem", marginBottom: "0.75rem" }}>
                新药品不用填写内部编码，系统会生成。供应商清单的商品编号只供核对，
                不代表诊所已有库存商品。货位是诊所内的柜架位置，可留空。
              </p>

              <div className="drug-catalog-preview-table-wrap">
                <table className="drug-preview-table">
                  <thead>
                    <tr>
                      <th>
                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.25rem",
                            cursor: "pointer",
                            fontWeight: 600,
                            userSelect: "none",
                          }}
                        >
                          <input
                            type="checkbox"
                            aria-label="全选或反选所有有效药品"
                            checked={
                              draftRows.length > 0 &&
                              draftRows.filter((r) => r.status !== "INVALID")
                                .length > 0 &&
                              draftRows.every(
                                (r, idx) =>
                                  r.status === "INVALID" ||
                                  selectedIndices.has(idx),
                              )
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                const allValid = new Set<number>();
                                draftRows.forEach((r, idx) => {
                                  if (r.status !== "INVALID") allValid.add(idx);
                                });
                                setSelectedIndices(allValid);
                              } else {
                                setSelectedIndices(new Set());
                              }
                            }}
                          />
                          <span>全选可导入行</span>
                        </label>
                      </th>
                      <th>行号</th>
                      <th>药品名称</th>
                      <th>规格</th>
                      <th>生产厂家</th>
                      <th>单位</th>
                      <th>药品编码</th>
                      <th>货位</th>
                      <th>置信度</th>
                      <th>状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draftRows.map((row, idx) => (
                      <tr
                        key={idx}
                        className={
                          row.status === "INVALID"
                            ? "drug-preview-row--invalid"
                            : undefined
                        }
                      >
                        <td style={{ padding: "0.5rem" }}>
                          <input
                            type="checkbox"
                            checked={selectedIndices.has(idx)}
                            disabled={row.status === "INVALID"}
                            onChange={() => toggleRow(idx)}
                          />
                        </td>
                        <td style={{ padding: "0.5rem" }}>#{row.rowNumber}</td>
                        <td style={{ padding: "0.5rem" }}>
                          <input
                            aria-label={`第 ${row.rowNumber} 行 药品名称`}
                            value={row.name}
                            onChange={(event) =>
                              updateName(idx, event.target.value)
                            }
                            style={{ width: "140px" }}
                          />
                          {row.genericName && (
                            <div
                              style={{ fontSize: "0.75rem", color: "#64748b" }}
                            >
                              {row.genericName}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          <input
                            aria-label={`第 ${row.rowNumber} 行 规格`}
                            value={row.specification ?? ""}
                            onChange={(event) =>
                              updateSpecification(idx, event.target.value)
                            }
                            style={{ width: "105px" }}
                          />
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          <input
                            aria-label={`第 ${row.rowNumber} 行 厂家`}
                            value={row.manufacturer ?? ""}
                            onChange={(event) => {
                              setHumanConfirmed(false);
                              setDraftRows((current) =>
                                current.map((item, index) =>
                                  index === idx
                                    ? {
                                        ...item,
                                        manufacturer: event.target.value,
                                      }
                                    : item,
                                ),
                              );
                            }}
                            style={{ width: "125px" }}
                          />
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          <input
                            aria-label={`第 ${row.rowNumber} 行 单位`}
                            value={row.baseStockUnit}
                            onChange={(event) =>
                              updateBaseStockUnit(idx, event.target.value)
                            }
                            placeholder="请补单位"
                            style={{ width: "70px" }}
                          />
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          <input
                            aria-label={`第 ${row.rowNumber} 行 内部编号`}
                            value={row.erpItemCode ?? ""}
                            readOnly
                            placeholder="创建时自动生成"
                            style={{
                              width: "115px",
                              fontSize: "0.8125rem",
                              padding: "3px 6px",
                              borderRadius: "var(--clinic-radius-control, 8px)",
                              border:
                                "1px solid var(--clinic-color-border, #cbd5e1)",
                            }}
                          />
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "0.25rem",
                            }}
                          >
                            <input
                              aria-label={`第 ${row.rowNumber} 行 货位`}
                              value={row.shelfLocation ?? ""}
                              onChange={(event) =>
                                updateShelfLocation(idx, event.target.value)
                              }
                              placeholder="未登记"
                              style={{
                                width: "90px",
                                fontSize: "0.8125rem",
                                padding: "3px 6px",
                                borderRadius:
                                  "var(--clinic-radius-control, 8px)",
                                border:
                                  "1px solid var(--clinic-color-border, #cbd5e1)",
                                color: row.shelfLocation
                                  ? "#166534"
                                  : "#64748b",
                                fontWeight: row.shelfLocation ? 600 : "normal",
                              }}
                            />
                            {row.autoMatchedLocation && (
                              <span
                                title="系统已自动读取仓库中该同品历史货位"
                                style={{
                                  fontSize: "0.6875rem",
                                  background: "#dcfce7",
                                  color: "#15803d",
                                  padding: "1px 4px",
                                  borderRadius:
                                    "var(--clinic-radius-control, 4px)",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                货位建议
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          {(row.confidence * 100).toFixed(0)}%
                        </td>
                        <td className="drug-preview-td--status">
                          <div className="drug-preview-status-block">
                            <StatusBadge
                              tone={
                                row.status === "VALID"
                                  ? "success"
                                  : row.status === "WARNING"
                                    ? "warning"
                                    : "danger"
                              }
                            >
                              {row.status === "VALID"
                                ? "有效"
                                : row.status === "WARNING"
                                  ? "提示"
                                  : "无效"}
                            </StatusBadge>
                            {row.errors.length > 0 && (
                              <p className="drug-preview-errors">
                                {row.errors.join("; ")}
                              </p>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div
                style={{
                  padding: "0.75rem",
                  background: "var(--clinic-color-surface-subtle, #f8fafc)",
                  borderRadius: 6,
                  border: "1px solid var(--clinic-color-border, #e2e8f0)",
                  marginBottom: "1rem",
                }}
              >
                <label
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "0.5rem",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={humanConfirmed}
                    onChange={(e) => setHumanConfirmed(e.target.checked)}
                    style={{ marginTop: "0.25rem" }}
                  />
                  <span style={{ fontSize: "0.875rem", lineHeight: 1.4 }}>
                    <strong>本人已核验上述所选药品主数据草稿</strong>
                    ，确认无误并同意批量建立正式目录。
                  </span>
                </label>
              </div>
            </div>
          )}

          {step === "SUCCESS" && (
            <div style={{ textAlign: "center", padding: "2rem 1rem" }}>
              <h3
                style={{
                  color: "var(--clinic-color-success, #16a34a)",
                  marginBottom: "0.5rem",
                }}
              >
                批量建档成功
              </h3>
              <p style={{ marginBottom: "1.5rem" }}>
                成功创建 <strong>{resultCount}</strong> 个药品目录记录及对应 ERP
                商品。临床用药映射须另行确认。
              </p>
              {existingCount > 0 && (
                <p>另有 {existingCount} 行已建档，无需重复创建。</p>
              )}
              <Button variant="primary" onClick={onClose}>
                完成并返回目录
              </Button>
            </div>
          )}
        </div>
        {step === "INPUT" && (
          <div className="drug-dialog-footer">
            <Button onClick={onClose} variant="secondary">
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleParse()}
              disabled={parsing || recognizing || (!matrix && !content.trim())}
            >
              {parsing ? "正在提取解析…" : "预览并核对"}
            </Button>
          </div>
        )}

        {step === "PREVIEW" && (
          <div className="drug-dialog-footer">
            <Button onClick={() => setStep("INPUT")} variant="secondary">
              返回修改输入
            </Button>
            <div style={{ display: "flex", gap: "0.75rem" }}>
              <Button onClick={onClose} variant="secondary">
                取消
              </Button>
              <Button
                variant="primary"
                onClick={handleConfirm}
                disabled={
                  confirming || selectedIndices.size === 0 || !humanConfirmed
                }
              >
                {confirming
                  ? "正在建档…"
                  : `确认导入所选 (${selectedIndices.size}项)`}
              </Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
