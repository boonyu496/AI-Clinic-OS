import { useState, useRef } from "react";
import { Button, StatusBadge } from "@ai-clinic/ui";
import {
  importDrugCatalogDraft,
  confirmDrugCatalogImport,
  type DrugCatalogImportDraftRow,
  type DrugCatalogItem,
} from "../api/clinic-api";
import { useFocusTrap } from "../useFocusTrap";
import { errorMessage } from "../workspace/ui-helpers";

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

  const containerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap({
    active: open,
    onEscape: onClose,
  });

  if (!open) return null;

  async function handleParse() {
    if (!content.trim()) {
      setError("请输入或粘贴需要导入的内容");
      return;
    }
    setParsing(true);
    setError(undefined);
    try {
      const res = await importDrugCatalogDraft(importType, content);
      setDraftRows(res.rows);
      setSelectedIndices(new Set());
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
    if (chosenRows.some((row) => !row.erpItemCode?.trim())) {
      setError("每条选中记录都须人工核对并填写 ERP 商品编码");
      return;
    }

    setConfirming(true);
    setError(undefined);
    try {
      const res = await confirmDrugCatalogImport(chosenRows);
      setResultCount(res.createdCount);
      setStep("SUCCESS");
      onImported(res.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setConfirming(false);
    }
  }

  function toggleRow(idx: number) {
    const next = new Set(selectedIndices);
    if (next.has(idx)) {
      next.delete(idx);
    } else {
      next.add(idx);
    }
    setSelectedIndices(next);
  }

  function updateErpCode(idx: number, code: string) {
    setDraftRows((rows) =>
      rows.map((row, rowIdx) =>
        rowIdx === idx ? { ...row, erpItemCode: code } : row,
      ),
    );
  }

  function handleFileRead(file: File) {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      if (text) {
        setContent(text);
      }
    };
    reader.readAsText(file);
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
      <section
        className="dialog-card drug-import-dialog"
        style={{ maxWidth: 840, width: "95%" }}
      >
        <header className="dialog-header">
          <div>
            <p className="eyebrow">批量建档</p>
            <h2 id="import-drug-dialog-title">
              CSV / 已识别文本导入药品主数据
            </h2>
          </div>
          <Button aria-label="关闭导入" onClick={onClose} variant="quiet">
            关闭
          </Button>
        </header>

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

        {step === "INPUT" && (
          <div>
            <div
              style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}
            >
              <Button
                variant={importType === "SPREADSHEET" ? "primary" : "secondary"}
                onClick={() => setImportType("SPREADSHEET")}
              >
                表格 CSV / 复制粘贴
              </Button>
              <Button
                variant={importType === "OCR_IMAGE" ? "primary" : "secondary"}
                onClick={() => setImportType("OCR_IMAGE")}
              >
                已识别文本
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
                    支持 CSV 逗号或制表符分隔格式。第一行建议为表头，如：
                    <br />
                    <code>药品名称,规格,剂型,包装单位,摆放货位,ERP编码</code>
                  </p>
                  <div style={{ margin: "0.5rem 0" }}>
                    <input
                      type="file"
                      accept=".csv,.txt"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleFileRead(file);
                      }}
                    />
                  </div>
                </div>
              ) : (
                <p
                  style={{
                    fontSize: "0.875rem",
                    color: "var(--clinic-color-text-secondary, #64748b)",
                  }}
                >
                  粘贴已由其他工具识别的文本。此入口不读取图片；解析结果仅供人工核对。
                </p>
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

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "0.75rem",
              }}
            >
              <Button onClick={onClose} variant="secondary">
                取消
              </Button>
              <Button
                variant="primary"
                onClick={handleParse}
                disabled={parsing || !content.trim()}
              >
                {parsing ? "正在提取解析…" : "解析草稿预览"}
              </Button>
            </div>
          </div>
        )}

        {step === "PREVIEW" && (
          <div>
            <p style={{ fontSize: "0.875rem", marginBottom: "0.75rem" }}>
              共提取 <strong>{draftRows.length}</strong>{" "}
              行。请核对识别结果。草稿仅供人工核验参考，未勾选行不会写入目录。
            </p>

            <div
              style={{
                maxHeight: 340,
                overflowY: "auto",
                border: "1px solid var(--clinic-color-border, #e2e8f0)",
                borderRadius: 6,
                marginBottom: "1rem",
              }}
            >
              <table
                style={{
                  width: "100%",
                  borderCollapse: "collapse",
                  fontSize: "0.875rem",
                }}
              >
                <thead>
                  <tr
                    style={{
                      background: "var(--clinic-color-surface-subtle, #f8fafc)",
                      borderBottom:
                        "1px solid var(--clinic-color-border, #e2e8f0)",
                      textAlign: "left",
                    }}
                  >
                    <th style={{ padding: "0.5rem" }}>选择</th>
                    <th style={{ padding: "0.5rem" }}>行号</th>
                    <th style={{ padding: "0.5rem" }}>药品名称</th>
                    <th style={{ padding: "0.5rem" }}>规格</th>
                    <th style={{ padding: "0.5rem" }}>单位</th>
                    <th style={{ padding: "0.5rem" }}>ERP 编码</th>
                    <th style={{ padding: "0.5rem" }}>货位</th>
                    <th style={{ padding: "0.5rem" }}>置信度</th>
                    <th style={{ padding: "0.5rem" }}>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {draftRows.map((row, idx) => (
                    <tr
                      key={idx}
                      style={{
                        borderBottom:
                          "1px solid var(--clinic-color-border, #e2e8f0)",
                        background:
                          row.status === "INVALID" ? "#fff1f2" : undefined,
                      }}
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
                        <strong>{row.name}</strong>
                        {row.genericName && (
                          <div
                            style={{ fontSize: "0.75rem", color: "#64748b" }}
                          >
                            {row.genericName}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: "0.5rem" }}>
                        {row.specification || "-"}
                      </td>
                      <td style={{ padding: "0.5rem" }}>{row.baseStockUnit}</td>
                      <td style={{ padding: "0.5rem" }}>
                        <input
                          aria-label={`第 ${row.rowNumber} 行 ERP 商品编码`}
                          value={row.erpItemCode ?? ""}
                          onChange={(event) =>
                            updateErpCode(idx, event.target.value)
                          }
                          placeholder="人工核对"
                        />
                      </td>
                      <td style={{ padding: "0.5rem" }}>
                        {row.shelfLocation ? (
                          <span>{row.shelfLocation}</span>
                        ) : (
                          <span style={{ color: "#94a3b8" }}>未登记</span>
                        )}
                      </td>
                      <td style={{ padding: "0.5rem" }}>
                        {(row.confidence * 100).toFixed(0)}%
                      </td>
                      <td style={{ padding: "0.5rem" }}>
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
                          <div
                            style={{ fontSize: "0.75rem", color: "#dc2626" }}
                          >
                            {row.errors.join("; ")}
                          </div>
                        )}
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
                  ，确认无误并同意批量建立正式目录及 ERP Item 映射。
                </span>
              </label>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between" }}>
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
              成功创建 <strong>{resultCount}</strong> 个药品主数据及对应 ERP
              条目。
            </p>
            <Button variant="primary" onClick={onClose}>
              完成并返回目录
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
