import { useState, useEffect, useRef } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  listIntakeDrafts,
  getIntakeDraft,
  createIntakeDraft,
  parseIntakeDraft,
  postIntakeDraft,
  type IntakeDraft,
  type IntakeDraftLine,
  type IntakePostingReceipt,
} from "../api/clinic-api";
import { errorMessage, formatDateTime } from "../workspace/ui-helpers";
import { useFocusTrap } from "../useFocusTrap";

export function DrugIntakeWorkbench() {
  const [drafts, setDrafts] = useState<IntakeDraft[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [selectedDraft, setSelectedDraft] = useState<IntakeDraft | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [postError, setPostError] = useState<string>();
  const [posting, setPosting] = useState(false);
  const [postingSuccess, setPostingSuccess] = useState<IntakePostingReceipt>();
  const [humanConfirmed, setHumanConfirmed] = useState(false);

  // Dialog states
  const [manualOpen, setManualOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);

  async function loadDraftList() {
    setLoading(true);
    setError(undefined);
    try {
      const list = await listIntakeDrafts();
      setDrafts(list);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDraftList();
  }, []);

  async function handleSelectDraft(draftId: string) {
    setDetailLoading(true);
    setPostError(undefined);
    setPostingSuccess(undefined);
    setHumanConfirmed(false);
    try {
      const draft = await getIntakeDraft(draftId);
      setSelectedDraft(draft);
    } catch (err) {
      setPostError(errorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }

  async function handlePostDraft() {
    if (!selectedDraft) return;
    if (!humanConfirmed) {
      setPostError("请先勾选人工核实确认声明");
      return;
    }

    setPosting(true);
    setPostError(undefined);
    try {
      const receipt = await postIntakeDraft({
        draftId: selectedDraft.id,
        idempotencyKey: selectedDraft.idempotencyKey,
        warehouseCode: selectedDraft.warehouseCode,
        lines: selectedDraft.lines.map((l) => ({
          drugName: l.drugName,
          erpItemCode: l.erpItemCode,
          batchId: l.batchId,
          expiryDate: l.expiryDate,
          quantity: l.quantity,
          uom: l.uom,
          unitPrice: l.unitPrice,
          shelfLocation: l.shelfLocation || null,
        })),
        humanConfirmed: true,
      });
      setPostingSuccess(receipt);
      setSelectedDraft((prev) =>
        prev
          ? {
              ...prev,
              status: "POSTED",
              erpStockEntryId: receipt.erpStockEntryId,
            }
          : null,
      );
      void loadDraftList();
    } catch (err) {
      setPostError(errorMessage(err));
    } finally {
      setPosting(false);
    }
  }

  return (
    <section
      aria-labelledby="purchasing-workbench-title"
      className="drug-intake-workbench"
    >
      <header style={{ marginBottom: "1rem" }}>
        <div
          style={{
            padding: "0.75rem 1rem",
            background: "#eff6ff",
            border: "1px solid #bfdbfe",
            borderRadius: 6,
            fontSize: "0.875rem",
            color: "#1e40af",
            marginBottom: "1rem",
          }}
        >
          <strong>事实源与审计规则</strong>：采购入库为 ERP
          账面库存的合法进货入库凭证。所有条目必须经人工确认后过账为 ERP
          Material Receipt / Stock Entry
          (docstatus=1)。过账后库存增加真实生效，全过程留存审计日志。
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <h3 id="purchasing-workbench-title" style={{ margin: 0 }}>
            采购进货入库工作台
          </h3>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <Button variant="secondary" onClick={() => setManualOpen(true)}>
              手动录入进货单
            </Button>
            <Button variant="primary" onClick={() => setOcrOpen(true)}>
              解析进货草稿 (CSV / 已识别文本)
            </Button>
          </div>
        </div>
      </header>

      {error && (
        <div
          className="drug-catalog-error"
          role="alert"
          style={{ marginBottom: "1rem" }}
        >
          <strong>加载进货单列表失败</strong>
          <span>{error}</span>
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "360px 1fr",
          gap: "1rem",
          alignItems: "start",
        }}
      >
        {/* Left: Draft & Receipt List */}
        <Card title="进货单与草稿记录">
          {loading && <div style={{ padding: "1rem" }}>正在加载进货记录…</div>}
          {!loading && drafts.length === 0 && (
            <div
              style={{
                padding: "2rem 1rem",
                textAlign: "center",
                color: "#64748b",
              }}
            >
              暂无进货草稿或过账单据。点击上方按钮新建进货单。
            </div>
          )}
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {drafts.map((d) => (
              <li
                key={d.id}
                onClick={() => void handleSelectDraft(d.id)}
                style={{
                  padding: "0.75rem",
                  borderBottom: "1px solid var(--clinic-color-border, #e2e8f0)",
                  cursor: "pointer",
                  background:
                    selectedDraft?.id === d.id
                      ? "var(--clinic-color-surface-subtle, #f1f5f9)"
                      : undefined,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "0.25rem",
                  }}
                >
                  <strong style={{ fontSize: "0.875rem" }}>
                    {d.draftType === "MANUAL"
                      ? "手动录入"
                      : d.draftType === "SPREADSHEET"
                        ? "CSV 文本"
                        : "已识别文本"}
                  </strong>
                  <StatusBadge
                    tone={d.status === "POSTED" ? "success" : "warning"}
                  >
                    {d.status === "POSTED"
                      ? "已过账(ERP)"
                      : d.status === "DRAFT"
                        ? "待复核草稿"
                        : d.status}
                  </StatusBadge>
                </div>
                <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                  目标仓库：{d.warehouseCode} · {d.lines.length} 个条目
                </div>
                {d.supplierName && (
                  <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                    供应商：{d.supplierName}
                  </div>
                )}
                {d.erpStockEntryId && (
                  <div
                    style={{
                      fontSize: "0.75rem",
                      color: "#16a34a",
                      fontWeight: 600,
                    }}
                  >
                    ERP凭证：{d.erpStockEntryId}
                  </div>
                )}
                <div
                  style={{
                    fontSize: "0.75rem",
                    color: "#94a3b8",
                    marginTop: "0.25rem",
                  }}
                >
                  {formatDateTime(d.createdAt)}
                </div>
              </li>
            ))}
          </ul>
        </Card>

        {/* Right: Selected Draft Detail & Posting */}
        <Card
          title={
            selectedDraft
              ? `进货单详情 (${selectedDraft.status === "POSTED" ? "已过账" : "草稿待复核"})`
              : "选择进货单"
          }
        >
          {detailLoading && (
            <div style={{ padding: "1rem" }}>正在加载进货单明细…</div>
          )}
          {!selectedDraft && !detailLoading && (
            <div
              style={{
                padding: "3rem 1rem",
                textAlign: "center",
                color: "#64748b",
              }}
            >
              请在左侧选择一份进货草稿或过账单据以查看明细及执行过账操作。
            </div>
          )}
          {selectedDraft && !detailLoading && (
            <div>
              {postingSuccess && (
                <div
                  style={{
                    padding: "0.75rem 1rem",
                    background: "#f0fdf4",
                    border: "1px solid #bbf7d0",
                    borderRadius: 6,
                    color: "#166534",
                    marginBottom: "1rem",
                  }}
                >
                  <strong>过账成功！</strong> ERP Stock Entry 凭证号：
                  <code>{postingSuccess.erpStockEntryId}</code>，入库时间：
                  {formatDateTime(postingSuccess.postedAt)}。已生成 docstatus=1
                  正式账面库存。
                </div>
              )}

              {postError && (
                <div
                  className="drug-catalog-error"
                  role="alert"
                  style={{ marginBottom: "1rem" }}
                >
                  <strong>过账失败</strong>
                  <span>{postError}</span>
                </div>
              )}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr 1fr",
                  gap: "0.75rem",
                  marginBottom: "1rem",
                  fontSize: "0.875rem",
                }}
              >
                <div>
                  <span style={{ color: "#64748b" }}>入库仓库：</span>
                  <strong>{selectedDraft.warehouseCode}</strong>
                </div>
                <div>
                  <span style={{ color: "#64748b" }}>供应商：</span>
                  <strong>{selectedDraft.supplierName || "未指定"}</strong>
                </div>
                <div>
                  <span style={{ color: "#64748b" }}>凭证状态：</span>
                  <StatusBadge
                    tone={
                      selectedDraft.status === "POSTED" ? "success" : "warning"
                    }
                  >
                    {selectedDraft.status === "POSTED"
                      ? "ERP 已过账 (docstatus=1)"
                      : "待人工审核过账"}
                  </StatusBadge>
                </div>
                {selectedDraft.erpStockEntryId && (
                  <div style={{ gridColumn: "1 / -1", marginTop: "0.25rem" }}>
                    <span style={{ color: "#64748b" }}>ERP 凭证编号：</span>
                    <strong style={{ color: "#16a34a" }}>
                      {selectedDraft.erpStockEntryId}
                    </strong>
                  </div>
                )}
              </div>

              <div
                style={{
                  overflowX: "auto",
                  marginBottom: "1.25rem",
                  border: "1px solid var(--clinic-color-border, #e2e8f0)",
                  borderRadius: 6,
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
                        background:
                          "var(--clinic-color-surface-subtle, #f8fafc)",
                        borderBottom:
                          "1px solid var(--clinic-color-border, #e2e8f0)",
                        textAlign: "left",
                      }}
                    >
                      <th style={{ padding: "0.5rem" }}>#</th>
                      <th style={{ padding: "0.5rem" }}>药品名称</th>
                      <th style={{ padding: "0.5rem" }}>ERP编码</th>
                      <th style={{ padding: "0.5rem" }}>进货批号</th>
                      <th style={{ padding: "0.5rem" }}>有效期至</th>
                      <th style={{ padding: "0.5rem" }}>数量</th>
                      <th style={{ padding: "0.5rem" }}>单价</th>
                      <th style={{ padding: "0.5rem" }}>建议货位</th>
                      <th style={{ padding: "0.5rem" }}>匹配状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedDraft.lines.map((line, idx) => (
                      <tr
                        key={line.id || idx}
                        style={{
                          borderBottom:
                            "1px solid var(--clinic-color-border, #e2e8f0)",
                        }}
                      >
                        <td style={{ padding: "0.5rem" }}>{idx + 1}</td>
                        <td style={{ padding: "0.5rem" }}>
                          <strong>{line.drugName}</strong>
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          <code>{line.erpItemCode}</code>
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          <span
                            style={{ fontFamily: "monospace", fontWeight: 600 }}
                          >
                            {line.batchId}
                          </span>
                        </td>
                        <td style={{ padding: "0.5rem" }}>{line.expiryDate}</td>
                        <td style={{ padding: "0.5rem" }}>
                          <strong>{line.quantity}</strong> {line.uom}
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          {line.unitPrice ? `￥${line.unitPrice}` : "-"}
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          {line.shelfLocation || (
                            <span style={{ color: "#94a3b8" }}>未登记</span>
                          )}
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          <StatusBadge
                            tone={
                              line.matchStatus === "MATCHED"
                                ? "success"
                                : "warning"
                            }
                          >
                            {line.matchStatus === "MATCHED"
                              ? "已匹配"
                              : "需核实"}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedDraft.status === "DRAFT" ? (
                <div
                  style={{
                    background: "var(--clinic-color-surface-subtle, #f8fafc)",
                    padding: "1rem",
                    borderRadius: 6,
                    border: "1px solid var(--clinic-color-border, #e2e8f0)",
                  }}
                >
                  <label
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "0.5rem",
                      cursor: "pointer",
                      marginBottom: "1rem",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={humanConfirmed}
                      onChange={(e) => setHumanConfirmed(e.target.checked)}
                      style={{ marginTop: "0.25rem" }}
                    />
                    <span style={{ fontSize: "0.875rem", lineHeight: 1.4 }}>
                      <strong>
                        本人已人工逐行核实上述药品实物批号、效期、数量及规格
                      </strong>
                      。确认正式过账至 ERP
                      仓库并增加账面库存。该操作不可撤销并将全程记录审计凭证。
                    </span>
                  </label>

                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <Button
                      variant="primary"
                      onClick={() => void handlePostDraft()}
                      disabled={posting || !humanConfirmed}
                    >
                      {posting ? "正在过账到 ERP…" : "人工确认并正式过账入库"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    fontSize: "0.875rem",
                    color: "#166534",
                    padding: "0.5rem 0",
                  }}
                >
                  ✓ 本单已于 {formatDateTime(selectedDraft.updatedAt)} 完成 ERP
                  账面过账，不可重复提交。
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {manualOpen && (
        <ManualIntakeDialog
          open={manualOpen}
          onClose={() => setManualOpen(false)}
          onCreated={(draft) => {
            setManualOpen(false);
            void loadDraftList().then(() => handleSelectDraft(draft.id));
          }}
        />
      )}

      {ocrOpen && (
        <OcrIntakeDialog
          open={ocrOpen}
          onClose={() => setOcrOpen(false)}
          onCreated={(draft) => {
            setOcrOpen(false);
            void loadDraftList().then(() => handleSelectDraft(draft.id));
          }}
        />
      )}
    </section>
  );
}

// ----------------------------------------------------
// Manual Intake Dialog (R5)
// ----------------------------------------------------
interface ManualIntakeDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: (draft: IntakeDraft) => void;
}

function ManualIntakeDialog({
  open,
  onClose,
  onCreated,
}: ManualIntakeDialogProps) {
  const [warehouseCode, setWarehouseCode] = useState("Stores - TC");
  const [supplierName, setSupplierName] = useState("");
  const [lines, setLines] = useState<
    Array<{
      drugName: string;
      erpItemCode: string;
      batchId: string;
      expiryDate: string;
      quantity: string;
      uom: string;
      unitPrice: string;
      shelfLocation: string;
    }>
  >([
    {
      drugName: "",
      erpItemCode: "",
      batchId: "",
      expiryDate: "",
      quantity: "",
      uom: "",
      unitPrice: "",
      shelfLocation: "",
    },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  const containerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap({ active: open, onEscape: onClose });

  if (!open) return null;

  function updateLine(index: number, key: string, val: string) {
    setLines((prev) =>
      prev.map((l, i) => (i === index ? { ...l, [key]: val } : l)),
    );
  }

  function addLine() {
    setLines((prev) => [
      ...prev,
      {
        drugName: "",
        erpItemCode: "",
        batchId: "",
        expiryDate: "",
        quantity: "",
        uom: "",
        unitPrice: "",
        shelfLocation: "",
      },
    ]);
  }

  function removeLine(idx: number) {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l) continue;
      if (!l.drugName.trim()) {
        setError(`第 ${i + 1} 行：药品名称为必填`);
        return;
      }
      if (!l.erpItemCode.trim()) {
        setError(`第 ${i + 1} 行：请从 ERP 核对并填写准确商品编码`);
        return;
      }
      if (!l.batchId.trim()) {
        setError(`第 ${i + 1} 行：进货批号为必填`);
        return;
      }
      if (!l.expiryDate.trim()) {
        setError(`第 ${i + 1} 行：有效期为必填（YYYY-MM-DD）`);
        return;
      }
      if (!l.quantity.trim() || Number(l.quantity) <= 0) {
        setError(`第 ${i + 1} 行：数量必须大于 0`);
        return;
      }
      if (!l.uom.trim() || !l.unitPrice.trim()) {
        setError(`第 ${i + 1} 行：采购单位和单价须人工确认`);
        return;
      }
    }

    setSaving(true);
    setError(undefined);
    try {
      const draft = await createIntakeDraft({
        draftType: "MANUAL",
        warehouseCode: warehouseCode.trim(),
        supplierName: supplierName.trim() || undefined,
        lines: lines.map((l, idx) => ({
          id: `line-${idx + 1}`,
          rowNumber: idx + 1,
          catalogItemId: null,
          drugName: l.drugName.trim(),
          erpItemCode: l.erpItemCode.trim(),
          batchId: l.batchId.trim(),
          expiryDate: l.expiryDate.trim(),
          quantity: l.quantity.trim(),
          uom: l.uom.trim(),
          unitPrice: l.unitPrice.trim(),
          shelfLocation: l.shelfLocation.trim() || null,
          confidence: 1.0,
          matchStatus: "UNRESOLVED",
          errors: [],
        })),
      });
      onCreated(draft);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      aria-labelledby="manual-intake-dialog-title"
      aria-modal="true"
      className="dialog-backdrop"
      ref={containerRef}
      role="dialog"
      tabIndex={-1}
    >
      <section className="dialog-card" style={{ maxWidth: 900, width: "95%" }}>
        <header className="dialog-header">
          <div>
            <p className="eyebrow">采购收货</p>
            <h2 id="manual-intake-dialog-title">手动录入采购进货单</h2>
          </div>
          <Button aria-label="关闭手动录入" onClick={onClose} variant="quiet">
            关闭
          </Button>
        </header>

        {error && (
          <div
            className="drug-catalog-error"
            role="alert"
            style={{ marginBottom: "1rem" }}
          >
            <strong>录入检查未通过</strong>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "1rem",
              marginBottom: "1rem",
            }}
          >
            <label>
              <strong>目标入库仓库 *</strong>
              <input
                required
                value={warehouseCode}
                onChange={(e) => setWarehouseCode(e.target.value)}
                placeholder="例如：Stores - TC"
                disabled={saving}
              />
            </label>
            <label>
              <span>供应商名称（选填）</span>
              <input
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="例如：国药控股"
                disabled={saving}
              />
            </label>
          </div>

          <div
            style={{
              maxHeight: 320,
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
                fontSize: "0.8125rem",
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
                  <th style={{ padding: "0.5rem" }}>#</th>
                  <th style={{ padding: "0.5rem" }}>药品名称 *</th>
                  <th style={{ padding: "0.5rem" }}>ERP编码</th>
                  <th style={{ padding: "0.5rem" }}>进货批号 *</th>
                  <th style={{ padding: "0.5rem" }}>有效期 * (YYYY-MM-DD)</th>
                  <th style={{ padding: "0.5rem" }}>数量 *</th>
                  <th style={{ padding: "0.5rem" }}>单位</th>
                  <th style={{ padding: "0.5rem" }}>单价</th>
                  <th style={{ padding: "0.5rem" }}>摆放货位</th>
                  <th style={{ padding: "0.5rem" }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => (
                  <tr
                    key={idx}
                    style={{
                      borderBottom:
                        "1px solid var(--clinic-color-border, #e2e8f0)",
                    }}
                  >
                    <td style={{ padding: "0.5rem" }}>{idx + 1}</td>
                    <td style={{ padding: "0.25rem" }}>
                      <input
                        required
                        style={{ width: "110px" }}
                        value={l.drugName}
                        onChange={(e) =>
                          updateLine(idx, "drugName", e.target.value)
                        }
                        placeholder="药名"
                      />
                    </td>
                    <td style={{ padding: "0.25rem" }}>
                      <input
                        style={{ width: "90px" }}
                        value={l.erpItemCode}
                        onChange={(e) =>
                          updateLine(idx, "erpItemCode", e.target.value)
                        }
                        placeholder="必须人工核对"
                      />
                    </td>
                    <td style={{ padding: "0.25rem" }}>
                      <input
                        required
                        style={{ width: "90px" }}
                        value={l.batchId}
                        onChange={(e) =>
                          updateLine(idx, "batchId", e.target.value)
                        }
                        placeholder="批号"
                      />
                    </td>
                    <td style={{ padding: "0.25rem" }}>
                      <input
                        required
                        style={{ width: "100px" }}
                        value={l.expiryDate}
                        onChange={(e) =>
                          updateLine(idx, "expiryDate", e.target.value)
                        }
                        placeholder="2027-12-31"
                      />
                    </td>
                    <td style={{ padding: "0.25rem" }}>
                      <input
                        required
                        type="number"
                        min="0.001"
                        step="any"
                        style={{ width: "60px" }}
                        value={l.quantity}
                        onChange={(e) =>
                          updateLine(idx, "quantity", e.target.value)
                        }
                      />
                    </td>
                    <td style={{ padding: "0.25rem" }}>
                      <input
                        style={{ width: "45px" }}
                        value={l.uom}
                        onChange={(e) => updateLine(idx, "uom", e.target.value)}
                      />
                    </td>
                    <td style={{ padding: "0.25rem" }}>
                      <input
                        style={{ width: "55px" }}
                        value={l.unitPrice}
                        onChange={(e) =>
                          updateLine(idx, "unitPrice", e.target.value)
                        }
                        placeholder="元"
                      />
                    </td>
                    <td style={{ padding: "0.25rem" }}>
                      <input
                        style={{ width: "80px" }}
                        value={l.shelfLocation}
                        onChange={(e) =>
                          updateLine(idx, "shelfLocation", e.target.value)
                        }
                        placeholder="A柜-1层"
                      />
                    </td>
                    <td style={{ padding: "0.25rem" }}>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeLine(idx)}
                          style={{
                            color: "#ef4444",
                            background: "none",
                            border: "none",
                            cursor: "pointer",
                          }}
                        >
                          删除
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginBottom: "1rem",
            }}
          >
            <Button variant="secondary" onClick={addLine}>
              + 添加一行明细
            </Button>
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
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "正在保存草稿…" : "保存为进货草稿"}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}

// ----------------------------------------------------
// OCR / Spreadsheet Intake Dialog (R6)
// ----------------------------------------------------
interface OcrIntakeDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: (draft: IntakeDraft) => void;
}

function OcrIntakeDialog({ open, onClose, onCreated }: OcrIntakeDialogProps) {
  const [docType, setDocType] = useState<"SPREADSHEET" | "OCR_IMAGE">(
    "OCR_IMAGE",
  );
  const [content, setContent] = useState("");
  const [warehouseCode, setWarehouseCode] = useState("Stores - TC");
  const [supplierName, setSupplierName] = useState("");
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [lines, setLines] = useState<IntakeDraftLine[]>([]);
  const [step, setStep] = useState<"INPUT" | "PREVIEW">("INPUT");

  const containerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap({ active: open, onEscape: onClose });

  if (!open) return null;

  async function handleParse() {
    if (!content.trim()) {
      setError("请输入或粘贴进货单数据");
      return;
    }
    setParsing(true);
    setError(undefined);
    try {
      const res = await parseIntakeDraft(docType, content);
      setLines(res.lines);
      setStep("PREVIEW");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setParsing(false);
    }
  }

  async function handleSaveDraft() {
    setSaving(true);
    setError(undefined);
    try {
      const draft = await createIntakeDraft({
        draftType: docType,
        warehouseCode: warehouseCode.trim(),
        supplierName: supplierName.trim() || undefined,
        lines,
      });
      onCreated(draft);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      aria-labelledby="ocr-intake-dialog-title"
      aria-modal="true"
      className="dialog-backdrop"
      ref={containerRef}
      role="dialog"
      tabIndex={-1}
    >
      <section className="dialog-card" style={{ maxWidth: 880, width: "95%" }}>
        <header className="dialog-header">
          <div>
            <p className="eyebrow">智能提取</p>
            <h2 id="ocr-intake-dialog-title">CSV / 已识别文本解析</h2>
          </div>
          <Button aria-label="关闭识别" onClick={onClose} variant="quiet">
            关闭
          </Button>
        </header>

        {error && (
          <div
            className="drug-catalog-error"
            role="alert"
            style={{ marginBottom: "1rem" }}
          >
            <strong>处理遇到问题</strong>
            <span>{error}</span>
          </div>
        )}

        {step === "INPUT" && (
          <div>
            <div
              style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}
            >
              <Button
                variant={docType === "OCR_IMAGE" ? "primary" : "secondary"}
                onClick={() => setDocType("OCR_IMAGE")}
              >
                已识别文本
              </Button>
              <Button
                variant={docType === "SPREADSHEET" ? "primary" : "secondary"}
                onClick={() => setDocType("SPREADSHEET")}
              >
                进货表格 CSV / 粘贴文本
              </Button>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "0.75rem",
                marginBottom: "0.75rem",
              }}
            >
              <label>
                <strong>目标入库仓库 *</strong>
                <input
                  required
                  value={warehouseCode}
                  onChange={(e) => setWarehouseCode(e.target.value)}
                  placeholder="Stores - TC"
                />
              </label>
              <label>
                <span>供应商（选填）</span>
                <input
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="例如：国药控股华东分公司"
                />
              </label>
            </div>

            <p
              style={{
                fontSize: "0.875rem",
                color: "#64748b",
                margin: "0.5rem 0",
              }}
            >
              {docType === "OCR_IMAGE"
                ? "粘贴已由其他工具识别的文本。此入口不读取图片；缺失或不确定的字段须人工核对，药名仅提供候选线索。"
                : "表格支持 CSV 格式：药品名称,ERP编码,批号,有效期,数量,单位,单价,货位"}
            </p>

            <textarea
              rows={9}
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
                docType === "OCR_IMAGE"
                  ? "送货单 供货单位: 国药控股\n1. 阿莫西林胶囊 批号: LOT20261001 效期: 2028-09-30 数量: 50 盒 单价: 12.50\n2. 布洛芬缓释胶囊 批号: LOT20260901 效期: 2027-12-31 数量: 30 盒 单价: 18.00"
                  : "药品名称,ERP编码,批号,有效期,数量,单位,单价,货位\n阿莫西林胶囊,ACI0146-SYNTH-DRUG,LOT20261001,2028-09-30,50,盒,12.50,A柜-1层"
              }
            />

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "0.75rem",
                marginTop: "1rem",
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
                {parsing ? "正在提取…" : "解析进货明细"}
              </Button>
            </div>
          </div>
        )}

        {step === "PREVIEW" && (
          <div>
            <p style={{ fontSize: "0.875rem", marginBottom: "0.75rem" }}>
              提取出 <strong>{lines.length}</strong>{" "}
              行明细。草稿仅为识别建议，请人工核对批号、效期与数量后再保存。
            </p>

            <div
              style={{
                maxHeight: 320,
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
                  fontSize: "0.8125rem",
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
                    <th style={{ padding: "0.5rem" }}>#</th>
                    <th style={{ padding: "0.5rem" }}>药品名称</th>
                    <th style={{ padding: "0.5rem" }}>ERP编码</th>
                    <th style={{ padding: "0.5rem" }}>批号</th>
                    <th style={{ padding: "0.5rem" }}>效期</th>
                    <th style={{ padding: "0.5rem" }}>数量</th>
                    <th style={{ padding: "0.5rem" }}>单价</th>
                    <th style={{ padding: "0.5rem" }}>货位</th>
                    <th style={{ padding: "0.5rem" }}>匹配状态</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, idx) => (
                    <tr
                      key={idx}
                      style={{
                        borderBottom:
                          "1px solid var(--clinic-color-border, #e2e8f0)",
                      }}
                    >
                      <td style={{ padding: "0.5rem" }}>{l.rowNumber}</td>
                      <td style={{ padding: "0.5rem" }}>
                        <strong>{l.drugName}</strong>
                      </td>
                      <td style={{ padding: "0.5rem" }}>
                        <code>{l.erpItemCode}</code>
                      </td>
                      <td style={{ padding: "0.5rem" }}>{l.batchId}</td>
                      <td style={{ padding: "0.5rem" }}>{l.expiryDate}</td>
                      <td style={{ padding: "0.5rem" }}>
                        {l.quantity} {l.uom}
                      </td>
                      <td style={{ padding: "0.5rem" }}>
                        {l.unitPrice ? `￥${l.unitPrice}` : "-"}
                      </td>
                      <td style={{ padding: "0.5rem" }}>
                        {l.shelfLocation || "未登记"}
                      </td>
                      <td style={{ padding: "0.5rem" }}>
                        <StatusBadge
                          tone={
                            l.matchStatus === "MATCHED" ? "success" : "warning"
                          }
                        >
                          {l.matchStatus === "MATCHED" ? "已匹配" : "需复核"}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <Button variant="secondary" onClick={() => setStep("INPUT")}>
                返回修改
              </Button>
              <div style={{ display: "flex", gap: "0.75rem" }}>
                <Button onClick={onClose} variant="secondary">
                  取消
                </Button>
                <Button
                  variant="primary"
                  onClick={handleSaveDraft}
                  disabled={saving}
                >
                  {saving ? "正在保存…" : "保存为进货草稿"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
