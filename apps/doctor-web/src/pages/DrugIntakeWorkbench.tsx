import { recognizeDrugImportDocuments } from "./drug-import-document-ocr";
import { useState, useEffect, useRef } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  listIntakeDrafts,
  getIntakeDraft,
  createIntakeDraft,
  updateIntakeDraft,
  parseIntakeDraft,
  postIntakeDraft,
  getDrugImportErpOptions,
  registerDrugImportSupplier,
  confirmDrugCatalogImport,
  type DrugImportErpOptions,
  type PurchaseIntakeReceipt,
  type IntakeDraft,
  type IntakeDraftLine,
  type IntakeLayoutDetectionResult,
} from "../api/clinic-api";
import { errorMessage, formatDateTime } from "../workspace/ui-helpers";
import { useFocusTrap } from "../useFocusTrap";
import { sha256ImportFile } from "./drug-import-image-ocr";
import {
  readDrugImportSheets,
  suggestDrugImportSheetIndex,
  type DrugImportSheet,
} from "./drug-import-spreadsheet";

export function DrugIntakeWorkbench({
  onDraftListChanged,
}: { onDraftListChanged?: () => void } = {}) {
  const [drafts, setDrafts] = useState<IntakeDraft[]>([]);
  const [pageOffset, setPageOffset] = useState(0);
  const [hasOlderDrafts, setHasOlderDrafts] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [selectedDraft, setSelectedDraft] = useState<IntakeDraft | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [postError, setPostError] = useState<string>();
  const [choices, setChoices] = useState<DrugImportErpOptions>();
  const [supplierCode, setSupplierCode] = useState("");
  const [newSupplierName, setNewSupplierName] = useState("");
  const [registeringSupplier, setRegisteringSupplier] = useState(false);
  const [receipt, setReceipt] = useState<PurchaseIntakeReceipt>();
  const [posting, setPosting] = useState(false);

  // Dialog states
  const [manualOpen, setManualOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<IntakeDraft>();

  async function loadDraftList(offset = 0) {
    setLoading(true);
    setError(undefined);
    try {
      const list = await listIntakeDrafts(21, offset);
      setDrafts(list.slice(0, 20));
      setPageOffset(offset);
      setHasOlderDrafts(list.length > 20);
      onDraftListChanged?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDraftList();
    void getDrugImportErpOptions()
      .then(setChoices)
      .catch((err) => setPostError(errorMessage(err)));
  }, []);

  async function handleSelectDraft(draftId: string, reviewedSupplier = "") {
    setDetailLoading(true);
    setPostError(undefined);
    setReceipt(undefined);
    setSupplierCode("");
    try {
      const draft = await getIntakeDraft(draftId);
      setSelectedDraft(draft);
      setReceipt(draft.purchaseReceipt);
      setSupplierCode(draft.purchaseReceipt?.supplierCode ?? reviewedSupplier);
    } catch (err) {
      setPostError(errorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }

  async function submitReceipt(approvedTotal?: string) {
    if (!selectedDraft || !supplierCode || posting) return;
    setPosting(true);
    setPostError(undefined);
    try {
      const result = await postIntakeDraft({
        draftId: selectedDraft.id,
        idempotencyKey: selectedDraft.idempotencyKey,
        warehouseCode: selectedDraft.warehouseCode,
        supplierCode,
        ...(approvedTotal === undefined ? {} : { approvedTotal }),
        lines: selectedDraft.lines,
        humanConfirmed: true,
      });
      if (!("purchaseReceiptId" in result))
        throw new Error("收货结果缺少采购单据，请联系维护人员核对原单。");
      setReceipt(result);
      if (result.status === "POSTED") {
        setSelectedDraft({ ...selectedDraft, status: "POSTED" });
        void loadDraftList();
      }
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
          className="drug-compliance-banner"
          style={{ marginBottom: "1rem" }}
        >
          <strong>收货入库</strong>
          ：上传清单，核对药品、批号和进货金额后确认入库。
          {!choices && "库存连接尚未就绪；当前可保留草稿，草稿不会增加库存。"}
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.5rem",
          }}
        >
          <h3 id="purchasing-workbench-title" style={{ margin: 0 }}>
            采购进货入库工作台
          </h3>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <Button
              variant="primary"
              aria-label="解析进货草稿 (CSV / 已识别文本)"
              onClick={() => setOcrOpen(true)}
            >
              ✨ 智能解析进货 (Excel / CSV / 文本)
            </Button>
            <Button variant="secondary" onClick={() => setManualOpen(true)}>
              手动录入进货单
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
          gap: "1rem",
          alignItems: "start",
        }}
        className="drug-intake-grid"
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
          <ul
            style={{
              listStyle: "none",
              padding: 0,
              margin: 0,
              maxHeight: 360,
              overflowY: "auto",
            }}
          >
            {drafts.map((d) => {
              const isSelected = selectedDraft?.id === d.id;
              const isPending =
                d.status === "DRAFT" || d.status === "CONFIRMED";
              return (
                <li
                  key={d.id}
                  tabIndex={0}
                  role="button"
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      void handleSelectDraft(d.id);
                    }
                  }}
                  onClick={() => void handleSelectDraft(d.id)}
                  className={`drug-draft-list-item ${
                    isPending ? "drug-draft-list-item--pending" : ""
                  } ${
                    isSelected ? "drug-draft-list-item--selected" : ""
                  }`.trim()}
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
                          ? "Excel / CSV 表格"
                          : "已识别文本"}
                    </strong>
                    <StatusBadge
                      tone={d.status === "POSTED" ? "success" : "warning"}
                    >
                      {d.status === "POSTED"
                        ? d.purchaseReceipt?.status === "POSTED"
                          ? "已入库 · 库存账已核对"
                          : "历史过账记录待核对"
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
                      原记录凭证号（待 ERP 核对）：{d.erpStockEntryId}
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
              );
            })}
          </ul>
          <div className="workspace-action-group" aria-label="进货记录翻页">
            <Button
              variant="secondary"
              disabled={loading || pageOffset === 0}
              onClick={() => void loadDraftList(Math.max(0, pageOffset - 20))}
            >
              较新记录
            </Button>
            <span>第 {Math.floor(pageOffset / 20) + 1} 页</span>
            <Button
              variant="secondary"
              disabled={loading || !hasOlderDrafts}
              onClick={() => void loadDraftList(pageOffset + 20)}
            >
              更早记录
            </Button>
          </div>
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
                  <strong>
                    {choices?.suppliers.find(
                      (supplier) => supplier.code === receipt?.supplierCode,
                    )?.name ||
                      selectedDraft.supplierName ||
                      "未指定"}
                  </strong>
                </div>
                <div>
                  <span style={{ color: "#64748b" }}>凭证状态：</span>
                  <StatusBadge
                    tone={
                      selectedDraft.status === "POSTED" ? "success" : "warning"
                    }
                  >
                    {receipt?.status === "POSTED"
                      ? "已入库 · 库存账已核对"
                      : selectedDraft.status === "POSTED"
                        ? "历史状态待库存系统核对"
                        : receipt?.status === "REVIEW_REQUIRED"
                          ? "金额待确认 · 库存未增加"
                          : "仅为待核对草稿"}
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
                    minWidth: 780,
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
                      <th style={{ padding: "0.5rem" }}>规格 / 厂家</th>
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
                          <span>{line.specification || "规格待核对"}</span>
                          <br />
                          <span>{line.manufacturer || "厂家未记录"}</span>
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
                          {line.unitPrice
                            ? `￥${line.unitPrice.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1")}`
                            : "-"}
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          {line.shelfLocation || (
                            <span style={{ color: "#94a3b8" }}>未登记</span>
                          )}
                        </td>
                        <td style={{ padding: "0.5rem" }}>
                          <StatusBadge
                            tone={
                              receipt?.status === "POSTED" ||
                              line.matchStatus === "MATCHED"
                                ? "success"
                                : "warning"
                            }
                          >
                            {receipt?.status === "POSTED"
                              ? "库存药品已核对"
                              : line.matchStatus === "MATCHED"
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
                  {(!receipt || receipt.status === "REVIEW_REQUIRED") && (
                    <Button
                      variant="secondary"
                      onClick={() => setEditingDraft(selectedDraft)}
                    >
                      {receipt ? "发现错误，修改资料" : "继续核对资料"}
                    </Button>
                  )}
                  <label>
                    供货公司
                    <select
                      aria-label="收货供货公司"
                      value={supplierCode}
                      disabled={posting || !!receipt}
                      onChange={(event) => setSupplierCode(event.target.value)}
                    >
                      <option value="">请选择供货公司</option>
                      {choices?.suppliers.map((supplier) => (
                        <option key={supplier.code} value={supplier.code}>
                          {supplier.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!receipt && (
                    <details>
                      <summary>清单上的供货公司不在列表中？</summary>
                      <label>
                        供货公司全称
                        <input
                          aria-label="新增供货公司全称"
                          value={newSupplierName}
                          onChange={(event) =>
                            setNewSupplierName(event.target.value)
                          }
                        />
                      </label>
                      <Button
                        disabled={
                          registeringSupplier ||
                          posting ||
                          !newSupplierName.trim()
                        }
                        onClick={() =>
                          void (async () => {
                            setRegisteringSupplier(true);
                            setPostError(undefined);
                            try {
                              const supplier = await registerDrugImportSupplier(
                                newSupplierName.trim(),
                              );
                              const updated = await getDrugImportErpOptions();
                              setChoices(updated);
                              setSupplierCode(supplier.code);
                              setNewSupplierName("");
                            } catch (err) {
                              setPostError(errorMessage(err));
                            } finally {
                              setRegisteringSupplier(false);
                            }
                          })()
                        }
                      >
                        {registeringSupplier
                          ? "正在登记…"
                          : "名称无误，登记供货公司"}
                      </Button>
                      <p>
                        请按清单完整公司名称登记；已有公司请直接选择。需要诊所管理权限，不会生成应付款。
                      </p>
                    </details>
                  )}
                  {receipt?.status === "REVIEW_REQUIRED" && (
                    <p role="status">
                      本次收货金额：{receipt.totalAmount} {receipt.currency}
                      。请与进货清单核对；确认后库存才会增加。
                    </p>
                  )}
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <Button
                      variant="primary"
                      disabled={!choices || !supplierCode || posting}
                      onClick={() =>
                        void submitReceipt(
                          receipt?.status === "REVIEW_REQUIRED"
                            ? receipt.totalAmount
                            : undefined,
                        )
                      }
                    >
                      {posting
                        ? "正在核对入库结果…"
                        : !choices
                          ? "正式入库暂未接通"
                          : receipt
                            ? "金额无误，确认入库"
                            : "核对收货金额"}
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
                  {receipt?.status === "POSTED"
                    ? `已入库，收货金额 ${receipt.totalAmount} ${receipt.currency}；单据 ${receipt.purchaseReceiptId}，库存账已核对。`
                    : "此记录原标记为已过账；须核对库存单据、金额与库存账后确认。"}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {manualOpen && (
        <ManualIntakeDialog
          choices={choices}
          open={manualOpen}
          onClose={() => setManualOpen(false)}
          onCreated={(draft) => {
            setManualOpen(false);
            void loadDraftList().then(() => handleSelectDraft(draft.id));
          }}
        />
      )}

      {(ocrOpen || editingDraft) && (
        <OcrIntakeDialog
          initialDraft={editingDraft}
          choices={choices}
          onChoicesUpdate={setChoices}
          open={ocrOpen || !!editingDraft}
          onClose={() => {
            setOcrOpen(false);
            setEditingDraft(undefined);
          }}
          onCreated={(draft) => {
            const reviewedSupplier =
              editingDraft?.id === draft.id ? supplierCode : "";
            setOcrOpen(false);
            setEditingDraft(undefined);
            void loadDraftList()
              .then(() => handleSelectDraft(draft.id, reviewedSupplier))
              .then(() => {
                if (draft.sourceAlreadyExists)
                  setPostError(
                    "这份文件已有记录，已打开原单；没有重复创建入库单。",
                  );
              });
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
  choices?: DrugImportErpOptions | undefined;
  open: boolean;
  onClose: () => void;
  onCreated: (draft: IntakeDraft) => void;
}

function ManualIntakeDialog({
  choices,
  open,
  onClose,
  onCreated,
}: ManualIntakeDialogProps) {
  const [warehouseCode] = useState(choices?.warehouseCode ?? "");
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
    const item =
      key === "erpItemCode"
        ? choices?.items.find((choice) => choice.code === val)
        : undefined;
    setLines((prev) =>
      prev.map((l, i) =>
        i === index
          ? {
              ...l,
              [key]: val,
              ...(item ? { drugName: item.name, uom: item.stockUnit } : {}),
              ...(key === "drugName" ? { erpItemCode: "" } : {}),
            }
          : l,
      ),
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
          specification: choices?.items.find(
            (item) => item.code === l.erpItemCode,
          )?.specification,
          manufacturer: choices?.items.find(
            (item) => item.code === l.erpItemCode,
          )?.manufacturer,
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
      <section className="dialog-card drug-intake-manual-dialog">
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
                value={choices?.warehouseName ?? "由系统带出本诊所药房"}
                readOnly
                placeholder="连接恢复后自动带出诊所药房"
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
                  <th style={{ padding: "0.5rem" }}>库存药品</th>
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
                      <select
                        style={{ width: "90px" }}
                        value={l.erpItemCode}
                        onChange={(e) =>
                          updateLine(idx, "erpItemCode", e.target.value)
                        }
                      >
                        <option value="">选择名称和规格</option>
                        {choices?.items.map((item) => (
                          <option key={item.code} value={item.code}>
                            {item.name} {item.specification} /{" "}
                            {item.manufacturer || "厂家未记录"}（
                            {item.stockUnit}）
                          </option>
                        ))}
                      </select>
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
  initialDraft?: IntakeDraft | undefined;
  choices?: DrugImportErpOptions | undefined;
  onChoicesUpdate?: ((choices: DrugImportErpOptions) => void) | undefined;
  open: boolean;
  onClose: () => void;
  onCreated: (draft: IntakeDraft) => void;
}

function OcrIntakeDialog({
  open,
  onClose,
  onCreated,
  choices,
  onChoicesUpdate,
  initialDraft,
}: OcrIntakeDialogProps) {
  const [docType, setDocType] = useState<"SPREADSHEET" | "OCR_IMAGE">(
    "SPREADSHEET",
  );
  const [content, setContent] = useState("");
  const [matrix, setMatrix] = useState<string[][] | null>(null);
  const [sheets, setSheets] = useState<DrugImportSheet[]>([]);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState(0);
  const [fileName, setFileName] = useState<string>("");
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
  const [sourceFileSha256, setSourceFileSha256] = useState<string>();
  const [layout, setLayout] = useState<IntakeLayoutDetectionResult | null>(
    null,
  );
  const [customMapping, setCustomMapping] = useState<Record<string, number>>(
    {},
  );
  const [showMappingAdjust, setShowMappingAdjust] = useState(false);
  const [warehouseCode] = useState(
    initialDraft?.warehouseCode ?? choices?.warehouseCode ?? "",
  );
  const [supplierName, setSupplierName] = useState("");
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [lines, setLines] = useState<IntakeDraftLine[]>(
    initialDraft?.lines ?? [],
  );
  const [step, setStep] = useState<"INPUT" | "PREVIEW">(
    initialDraft ? "PREVIEW" : "INPUT",
  );
  const [identityReviewed, setIdentityReviewed] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [recognizing, setRecognizing] = useState(false);
  const [ocrProgress, setOcrProgress] = useState("");
  const [ocrConfidence, setOcrConfidence] = useState<number>();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  useFocusTrap({ active: open, onEscape: onClose });

  if (!open) return null;

  async function handleFileUpload(file: File) {
    setError(undefined);
    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith(".pdf")) {
      setDocType("OCR_IMAGE");
      await handleImageUpload([file]);
      return;
    }

    if (
      lowerName.endsWith(".xlsx") ||
      lowerName.endsWith(".xls") ||
      lowerName.endsWith(".csv")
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
        setSourceFileSha256(await sha256ImportFile(file));
        setDocType("SPREADSHEET");
      } catch (err) {
        setError(`读取表格文件失败: ${errorMessage(err)}`);
      }
    } else if (/\.txt$/i.test(file.name) && file.size <= 8 * 1024 * 1024) {
      try {
        const text = await file.text();
        setSourceFileSha256(await sha256ImportFile(file));
        setFileName(file.name);
        setSourcePhoto(undefined);
        setSourcePhotos([]);
        setMatrix(null);
        setSheets([]);
        setContent(text);
      } catch (err) {
        setError(`读取文本文件失败: ${errorMessage(err)}`);
      }
    } else setError("请选择 Excel、CSV、TXT；照片或PDF请使用拍照识别入口。");
  }

  async function handleImageUpload(files: File[]) {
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
      setSourceFileSha256(result.sourceHash);
      setOcrConfidence(result.confidence);
      setOcrProgress("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRecognizing(false);
    }
  }

  async function executeParse(mappingOverride?: Record<string, number>) {
    if (!matrix && !content.trim()) {
      setError("请上传文件或输入进货单数据");
      return;
    }
    setParsing(true);
    setError(undefined);
    try {
      const activeMapping = mappingOverride ?? customMapping;
      const res = await parseIntakeDraft(
        docType,
        matrix ? undefined : content,
        matrix ?? undefined,
        Object.keys(activeMapping).length > 0 ? activeMapping : undefined,
      );
      setLines(res.lines);
      setIdentityReviewed(false);
      if (res.inventoryLookupWarning) setError(res.inventoryLookupWarning);
      setLayout(res.layout ?? null);
      if (res.layout) {
        const initialMapping: Record<string, number> = {};
        for (const [k, v] of Object.entries(res.layout.fieldIndices)) {
          if (v !== undefined) initialMapping[k] = v;
        }
        setCustomMapping({ ...initialMapping, ...activeMapping });
      }
      setStep("PREVIEW");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setParsing(false);
    }
  }

  function handleMappingChange(field: string, colIdx: number) {
    const updated = { ...customMapping, [field]: colIdx };
    setCustomMapping(updated);
    void executeParse(updated);
  }

  function updateParsedLine(
    index: number,
    field: keyof IntakeDraftLine,
    value: string,
  ) {
    setIdentityReviewed(false);
    const item =
      field === "erpItemCode"
        ? choices?.items.find((choice) => choice.code === value)
        : undefined;
    setLines((current) =>
      current.map((line, rowIndex) =>
        rowIndex === index
          ? {
              ...line,
              [field]: value,
              errors: [],
              ...(item
                ? {
                    drugName: item.name,
                    specification: item.specification,
                    manufacturer: item.manufacturer,
                    matchStatus: "MATCHED" as const,
                  }
                : {}),
              ...(["drugName", "specification", "manufacturer"].includes(field)
                ? { erpItemCode: "", matchStatus: "UNRESOLVED" as const }
                : {}),
            }
          : line,
      ),
    );
  }

  async function createMissingDrugs() {
    if (!identityReviewed) {
      setError("请先核对名称、规格、厂家和采购单位并勾选确认。");
      return;
    }
    const missing = lines.filter((line) => !line.erpItemCode);
    if (!missing.length) return;
    setSaving(true);
    setError(undefined);
    try {
      const created = await confirmDrugCatalogImport(
        missing.map((line) => ({
          rowNumber: line.rowNumber,
          rawText: line.rawText ?? "",
          name: line.drugName,
          ...(line.specification ? { specification: line.specification } : {}),
          ...(line.manufacturer ? { manufacturer: line.manufacturer } : {}),
          baseStockUnit: line.uom,
          shelfLocation: line.shelfLocation,
          confidence: line.confidence,
          errors: [],
          status: "VALID" as const,
        })),
      );
      const updated = await getDrugImportErpOptions();
      onChoicesUpdate?.(updated);
      setLines((current) =>
        current.map((line) => {
          const item = created.items.find(
            (drug) =>
              drug.name === line.drugName &&
              (drug.specification ?? "") === (line.specification ?? "") &&
              (drug.manufacturer ?? "") === (line.manufacturer ?? "") &&
              drug.inventoryItemCode,
          );
          return item
            ? {
                ...line,
                erpItemCode: item.inventoryItemCode!,
                matchStatus: "MATCHED",
              }
            : line;
        }),
      );
      setIdentityReviewed(false);
      if (created.failedRows?.length)
        setError(
          `已创建 ${created.createdCount} 行；未完成：${created.failedRows.map((row) => `第 ${row.rowNumber} 行 ${row.message}`).join("；")}。原清单行已保留。`,
        );
      else if (created.createdCount < missing.length)
        setError(
          "部分药品已存在，请在对应行选择已有库存药品；原清单行已保留。",
        );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function currentLineErrors(line: IntakeDraftLine): string[] {
    const errors: string[] = [];
    if (!line.drugName.trim()) errors.push("药名");
    if (!line.erpItemCode.trim()) errors.push("选择库存药品的名称和规格");
    if (!line.batchId.trim()) errors.push("批号");
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(line.expiryDate);
    const expiry = dateMatch
      ? new Date(
          Date.UTC(
            Number(dateMatch[1]),
            Number(dateMatch[2]) - 1,
            Number(dateMatch[3]),
          ),
        )
      : null;
    if (
      !dateMatch ||
      !expiry ||
      expiry.getUTCFullYear() !== Number(dateMatch[1]) ||
      expiry.getUTCMonth() + 1 !== Number(dateMatch[2]) ||
      expiry.getUTCDate() !== Number(dateMatch[3])
    )
      errors.push("真实的效期日期");
    if (
      !/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(line.quantity) ||
      Number(line.quantity) <= 0
    )
      errors.push("正数数量");
    if (!line.uom.trim()) errors.push("单位");
    if (!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(line.unitPrice))
      errors.push("单价");
    return errors;
  }

  async function handleSaveDraft() {
    setSaving(true);
    setError(undefined);
    try {
      const draft = initialDraft
        ? await updateIntakeDraft(
            initialDraft.id,
            initialDraft.version ?? 1,
            lines,
          )
        : await createIntakeDraft({
            draftType: docType,
            warehouseCode: warehouseCode.trim(),
            supplierName: supplierName.trim() || undefined,
            sourceFileName: sourceFileSha256 ? fileName : undefined,
            sourceFileSha256,
            sourceSheetName: sheets[selectedSheetIndex]?.name,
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
      <section className="dialog-card drug-intake-ocr-dialog">
        <header className="dialog-header drug-intake-ocr-dialog__header">
          <div>
            <p className="eyebrow">多格式自适应导入</p>
            <h2 id="ocr-intake-dialog-title">Excel / CSV / 识别文本智能录入</h2>
          </div>
          <Button aria-label="关闭识别" onClick={onClose} variant="quiet">
            关闭
          </Button>
        </header>

        <div className="drug-intake-ocr-dialog__body">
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
                  variant={docType === "SPREADSHEET" ? "primary" : "secondary"}
                  onClick={() => {
                    setDocType("SPREADSHEET");
                    setContent("");
                    setMatrix(null);
                    setSheets([]);
                    setCustomMapping({});
                    setSourceFileSha256(undefined);
                  }}
                >
                  表格文件 (.xlsx / .xls / .csv)
                </Button>
                <Button
                  variant={docType === "OCR_IMAGE" ? "primary" : "secondary"}
                  onClick={() => {
                    setDocType("OCR_IMAGE");
                    setContent("");
                    setMatrix(null);
                    setSheets([]);
                    setCustomMapping({});
                    setSourceFileSha256(undefined);
                  }}
                >
                  拍照识别 / 粘贴文本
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
                    value={choices?.warehouseName ?? "由系统带出本诊所药房"}
                    readOnly
                    placeholder="由诊所管理员确认的 ERP 仓库"
                  />
                </label>
                <label>
                  <span>供应商（选填）</span>
                  <input
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="例如：四川聚创医药 / 国药控股"
                  />
                </label>
              </div>

              {docType === "SPREADSHEET" && (
                <div style={{ marginBottom: "1rem" }}>
                  {/* Drag and Drop Zone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      const file = e.dataTransfer.files[0];
                      if (file) void handleFileUpload(file);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    style={{
                      border: `2px dashed ${isDragging ? "var(--clinic-color-primary-600, #0d9488)" : "var(--clinic-color-border, #cbd5e1)"}`,
                      borderRadius: "var(--clinic-radius-control, 8px)",
                      padding: "1.75rem 1rem",
                      textAlign: "center",
                      cursor: "pointer",
                      background: isDragging
                        ? "var(--clinic-color-surface-subtle, #f0f9ff)"
                        : "#f8fafc",
                      transition: "all 0.2s ease",
                      marginBottom: "0.75rem",
                    }}
                  >
                    <input
                      type="file"
                      ref={fileInputRef}
                      accept=".xlsx,.xls,.csv,.txt"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleFileUpload(file);
                      }}
                    />
                    <div
                      style={{ fontSize: "1.75rem", marginBottom: "0.5rem" }}
                    >
                      📊
                    </div>
                    <strong>
                      {fileName
                        ? `已选择文件：${fileName}`
                        : "点击选择或直接拖拽 Excel (.xlsx, .xls) 或 CSV 文件到此处"}
                    </strong>
                    <div
                      style={{
                        fontSize: "0.75rem",
                        color: "#64748b",
                        marginTop: "0.25rem",
                      }}
                    >
                      支持任意排列与多余列，系统自动探测真实表头，仅录入指定字段，无关列自动过滤
                    </div>
                  </div>

                  {sheets.length > 1 && (
                    <label
                      style={{ display: "block", marginBottom: "0.75rem" }}
                    >
                      选择含进货明细的工作表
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

                  <details style={{ fontSize: "0.8125rem", color: "#64748b" }}>
                    <summary
                      style={{ cursor: "pointer", marginBottom: "0.5rem" }}
                    >
                      或在此直接粘贴 CSV 文本数据（点击展开）
                    </summary>
                    <textarea
                      rows={6}
                      style={{
                        width: "100%",
                        fontFamily: "monospace",
                        fontSize: "0.8125rem",
                        padding: "0.5rem",
                        boxSizing: "border-box",
                      }}
                      value={content}
                      onChange={(e) => {
                        setContent(e.target.value);
                        if (e.target.value.trim()) {
                          setMatrix(null);
                          setSourceFileSha256(undefined);
                          setFileName("");
                        }
                      }}
                      placeholder="药品名称,商品规格,生产批号,效期,数量,单位,单价,货位"
                    />
                  </details>
                </div>
              )}

              {docType === "OCR_IMAGE" && (
                <div>
                  <input
                    aria-label="选择进货清单照片"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    multiple
                    disabled={recognizing}
                    onChange={(event) => {
                      const files = Array.from(event.target.files ?? []);
                      if (files.length) void handleImageUpload(files);
                    }}
                  />
                  {ocrProgress && <p role="status">{ocrProgress}</p>}
                  {ocrConfidence !== undefined && ocrConfidence < 70 && (
                    <p role="alert">
                      照片文字较模糊，请重拍或逐行修改识别结果。
                    </p>
                  )}
                  <p
                    style={{
                      fontSize: "0.875rem",
                      color: "#64748b",
                      margin: "0.5rem 0",
                    }}
                  >
                    可一次选择多张照片或PDF（最多10页），在本机识别，文字会填入下方。也可粘贴已有文字；缺失或不确定的字段请对照原单核对。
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
                    placeholder="送货单 供货单位: 聚创医药\n1. 曲咪新乳膏 15g 批号: 240801 效期: 2026-08-09 数量: 10 支 单价: 6.50\n2. 注射用氨曲南 0.5g 批号: 20240902 效期: 2027-09-14 数量: 20 盒 单价: 15.80"
                  />
                </div>
              )}
            </div>
          )}

          {step === "PREVIEW" && (
            <div>
              {/* Adaptive Detection Banner */}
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
                <strong>✓ 自适应布局分析完成：</strong>
                <span>
                  提取 <strong>{lines.length}</strong> 行待核对进货明细。
                  {layout && layout.ignoredColumns.length > 0 && (
                    <span>
                      系统已自动识别并过滤{" "}
                      <strong>{layout.ignoredColumns.length}</strong>{" "}
                      列无关干扰数据（如订单提交日期、出库日期、往来单位、质量标准等）。
                    </span>
                  )}
                </span>
              </div>

              {/* Column Mapping Adjust Accordion */}
              <label className="field-hint">
                <input
                  type="checkbox"
                  checked={identityReviewed}
                  disabled={saving}
                  onChange={(event) =>
                    setIdentityReviewed(event.target.checked)
                  }
                />
                我已核对名称、规格、厂家和采购单位；已有药品对应正确。新药品按清单采购单位建档。
              </label>
              {lines.some((line) => !line.erpItemCode) && (
                <Button
                  variant="secondary"
                  disabled={saving || !identityReviewed}
                  onClick={() => void createMissingDrugs()}
                >
                  {saving ? "正在建档，请保留当前清单…" : "先为未建档药品建档"}
                </Button>
              )}
              {layout && layout.headers.length > 0 && (
                <div
                  style={{
                    border: "1px solid #e2e8f0",
                    borderRadius: 6,
                    padding: "0.75rem",
                    marginBottom: "1rem",
                    background: "#f8fafc",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      cursor: "pointer",
                    }}
                    onClick={() => setShowMappingAdjust(!showMappingAdjust)}
                  >
                    <strong style={{ fontSize: "0.875rem" }}>
                      ⚙ 智能字段映射与列探测微调 (
                      {showMappingAdjust ? "收起" : "展开调整"})
                    </strong>
                    <span style={{ fontSize: "0.75rem", color: "#64748b" }}>
                      {layout.headerRowIndex < 0
                        ? "未识别表头，请选择对应列"
                        : `表头识别于第 ${layout.headerRowIndex + 1} 行`}
                      ，共 {layout.headers.length} 列
                    </span>
                  </div>

                  {showMappingAdjust && (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          "repeat(auto-fill, minmax(200px, 1fr))",
                        gap: "0.75rem",
                        marginTop: "0.75rem",
                        paddingTop: "0.75rem",
                        borderTop: "1px solid #e2e8f0",
                      }}
                    >
                      {[
                        { field: "drugName", label: "药品名称 *" },
                        { field: "specification", label: "商品规格" },
                        { field: "batchId", label: "生产批号 *" },
                        { field: "expiryDate", label: "有效期至 *" },
                        { field: "quantity", label: "进货数量 *" },
                        { field: "uom", label: "单位 *" },
                        { field: "unitPrice", label: "单价 *" },
                        { field: "shelfLocation", label: "货位" },
                        { field: "erpItemCode", label: "ERP编码" },
                      ].map((cfg) => (
                        <div key={cfg.field}>
                          <label
                            style={{
                              display: "block",
                              fontSize: "0.75rem",
                              fontWeight: 600,
                              marginBottom: "0.25rem",
                            }}
                          >
                            {cfg.label}
                          </label>
                          <select
                            style={{
                              width: "100%",
                              padding: "0.25rem 0.5rem",
                              fontSize: "0.8125rem",
                              borderRadius: "var(--clinic-radius-control, 8px)",
                              border:
                                "1px solid var(--clinic-color-border, #cbd5e1)",
                            }}
                            value={customMapping[cfg.field] ?? -1}
                            onChange={(e) =>
                              handleMappingChange(
                                cfg.field,
                                Number(e.target.value),
                              )
                            }
                          >
                            <option value={-1}>-- 未映射 (留空) --</option>
                            {layout.headers.map((h, colIdx) => (
                              <option key={colIdx} value={colIdx}>
                                第 {colIdx + 1} 列: {h || `列${colIdx + 1}`}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="drug-intake-preview-table-wrap">
                <table className="drug-preview-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>药品名称</th>
                      <th>库存药品</th>
                      <th>批号</th>
                      <th>效期</th>
                      <th>数量</th>
                      <th>单价</th>
                      <th>货位</th>
                      <th>状态</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, idx) => {
                      const lineErrors = currentLineErrors(l);
                      const hasErrors = lineErrors.length > 0;
                      return (
                        <tr
                          key={idx}
                          className={
                            hasErrors
                              ? "drug-preview-row--has-errors"
                              : undefined
                          }
                        >
                          <td style={{ padding: "0.5rem" }}>{l.rowNumber}</td>
                          <td className="drug-preview-td--name">
                            <div className="drug-preview-name-stack">
                              <input
                                className="drug-preview-input--primary"
                                aria-label={`第 ${l.rowNumber} 行 药品名称`}
                                value={l.drugName}
                                onChange={(event) =>
                                  updateParsedLine(
                                    idx,
                                    "drugName",
                                    event.target.value,
                                  )
                                }
                                placeholder="药品名称"
                              />
                              <div className="drug-preview-name-meta">
                                <input
                                  className="drug-preview-input--secondary"
                                  aria-label={`第 ${l.rowNumber} 行 规格`}
                                  value={l.specification ?? ""}
                                  onChange={(event) =>
                                    updateParsedLine(
                                      idx,
                                      "specification",
                                      event.target.value,
                                    )
                                  }
                                  placeholder="规格"
                                />
                                <input
                                  className="drug-preview-input--secondary"
                                  aria-label={`第 ${l.rowNumber} 行 厂家`}
                                  value={l.manufacturer ?? ""}
                                  onChange={(event) =>
                                    updateParsedLine(
                                      idx,
                                      "manufacturer",
                                      event.target.value,
                                    )
                                  }
                                  placeholder="生产厂家"
                                />
                              </div>
                              {l.rawText && (
                                <details className="drug-preview-raw-text">
                                  <summary>原清单文字</summary>
                                  <small>{l.rawText}</small>
                                </details>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: "0.5rem" }}>
                            <select
                              aria-label={`第 ${l.rowNumber} 行 库存药品`}
                              value={l.erpItemCode}
                              onChange={(event) =>
                                updateParsedLine(
                                  idx,
                                  "erpItemCode",
                                  event.target.value,
                                )
                              }
                              style={{ width: "105px" }}
                            >
                              <option value="">选择名称和规格</option>
                              {choices?.items.map((item) => (
                                <option key={item.code} value={item.code}>
                                  {item.name} {item.specification} /{" "}
                                  {item.manufacturer || "厂家未记录"}（
                                  {item.stockUnit}）
                                </option>
                              ))}
                            </select>
                          </td>
                          <td style={{ padding: "0.5rem" }}>
                            <input
                              aria-label={`第 ${l.rowNumber} 行 批号`}
                              value={l.batchId}
                              onChange={(event) =>
                                updateParsedLine(
                                  idx,
                                  "batchId",
                                  event.target.value,
                                )
                              }
                              style={{ width: "95px" }}
                            />
                          </td>
                          <td style={{ padding: "0.5rem" }}>
                            <input
                              aria-label={`第 ${l.rowNumber} 行 效期`}
                              value={l.expiryDate}
                              onChange={(event) =>
                                updateParsedLine(
                                  idx,
                                  "expiryDate",
                                  event.target.value,
                                )
                              }
                              style={{ width: "100px" }}
                            />
                          </td>
                          <td className="drug-preview-td--qty">
                            <div className="drug-preview-qty-row">
                              <input
                                className="drug-preview-qty-input"
                                aria-label={`第 ${l.rowNumber} 行 数量`}
                                value={l.quantity}
                                onChange={(event) =>
                                  updateParsedLine(
                                    idx,
                                    "quantity",
                                    event.target.value,
                                  )
                                }
                              />
                              <span
                                className="drug-preview-uom-sep"
                                aria-hidden="true"
                              >
                                /
                              </span>
                              <input
                                className="drug-preview-uom-input"
                                aria-label={`第 ${l.rowNumber} 行 单位`}
                                value={l.uom}
                                onChange={(event) =>
                                  updateParsedLine(
                                    idx,
                                    "uom",
                                    event.target.value,
                                  )
                                }
                              />
                            </div>
                          </td>
                          <td style={{ padding: "0.5rem" }}>
                            <input
                              aria-label={`第 ${l.rowNumber} 行 单价`}
                              value={l.unitPrice}
                              onChange={(event) =>
                                updateParsedLine(
                                  idx,
                                  "unitPrice",
                                  event.target.value,
                                )
                              }
                              style={{ width: "65px" }}
                            />
                          </td>
                          <td style={{ padding: "0.5rem" }}>
                            <input
                              aria-label={`第 ${l.rowNumber} 行 货位（可选）`}
                              value={l.shelfLocation ?? ""}
                              onChange={(event) =>
                                updateParsedLine(
                                  idx,
                                  "shelfLocation",
                                  event.target.value,
                                )
                              }
                              placeholder="未登记"
                              style={{ width: "85px" }}
                            />
                          </td>
                          <td className="drug-preview-td--status">
                            <div className="drug-preview-status-block">
                              <StatusBadge
                                tone={
                                  lineErrors.length === 0
                                    ? "success"
                                    : "warning"
                                }
                              >
                                {lineErrors.length === 0 ? "可保存" : "需补齐"}
                              </StatusBadge>
                              {hasErrors && (
                                <p className="drug-preview-errors">
                                  {lineErrors.join("、")}
                                </p>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: "0.5rem" }}>
                            <button
                              type="button"
                              aria-label={`移除第 ${l.rowNumber} 行`}
                              onClick={() => {
                                setIdentityReviewed(false);
                                setLines((current) =>
                                  current.filter(
                                    (_, rowIndex) => rowIndex !== idx,
                                  ),
                                );
                              }}
                            >
                              移除
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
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
              onClick={() => void executeParse()}
              disabled={parsing || recognizing || (!matrix && !content.trim())}
            >
              {parsing ? "正在自适应分析…" : "智能解析进货明细"}
            </Button>
          </div>
        )}

        {step === "PREVIEW" && (
          <div className="drug-dialog-footer">
            {!initialDraft && (
              <Button variant="secondary" onClick={() => setStep("INPUT")}>
                返回修改
              </Button>
            )}
            <div style={{ display: "flex", gap: "0.75rem" }}>
              <Button onClick={onClose} variant="secondary">
                取消
              </Button>
              <Button
                variant="primary"
                onClick={handleSaveDraft}
                disabled={saving || lines.length === 0}
              >
                {saving ? "正在保存…" : "保存待核对草稿"}
              </Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
