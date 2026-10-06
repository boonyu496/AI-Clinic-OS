import { useState, useEffect } from "react";
import { Card, StatusBadge } from "@ai-clinic/ui";
import { listIntakeDrafts, type IntakeDraft } from "../api/clinic-api";
import { errorMessage, formatDateTime } from "../workspace/ui-helpers";

export function DrugStockMovesWorkbench() {
  const [drafts, setDrafts] = useState<IntakeDraft[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    setLoading(true);
    void listIntakeDrafts()
      .then((res) => {
        if (!active) return;
        setDrafts(res.filter((d) => d.status === "POSTED"));
      })
      .catch((err) => {
        if (!active) return;
        setError(errorMessage(err));
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section aria-labelledby="stock-moves-title" className="stock-moves-workbench">
      <Card title="库存事务与批次流水">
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
          <strong>事实源与不可篡改约束</strong>：本工作台仅展示经由可审计凭证过账的库存变动（采购收货与发药核验）。系统禁止任何直接改动库存余额的操作，所有出入库必须具备对应 ERP Stock Entry 或发药核验单据。
        </div>

        {error && (
          <div className="drug-catalog-error" role="alert" style={{ marginBottom: "1rem" }}>
            <strong>加载库存事务失败</strong>
            <span>{error}</span>
          </div>
        )}

        {loading && <div style={{ padding: "1rem" }}>正在加载库存流水…</div>}

        {!loading && drafts.length === 0 && (
          <div style={{ padding: "3rem 1rem", textAlign: "center", color: "#64748b" }}>
            暂无可查的已过账入库事务记录。当在“采购收货”完成入库过账后，此处将自动展示 ERP 凭证流水。
          </div>
        )}

        {!loading && drafts.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {drafts.map((d) => (
              <div
                key={d.id}
                style={{
                  border: "1px solid var(--clinic-color-border, #e2e8f0)",
                  borderRadius: 6,
                  padding: "1rem",
                  background: "var(--clinic-color-surface, #fff)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
                  <div>
                    <strong style={{ fontSize: "1rem", color: "#0f172a" }}>
                      ERP Stock Entry 凭证：{d.erpStockEntryId}
                    </strong>
                    <span style={{ fontSize: "0.8125rem", color: "#64748b", marginLeft: "0.75rem" }}>
                      过账时间：{formatDateTime(d.updatedAt)}
                    </span>
                  </div>
                  <StatusBadge tone="success">ERP 已过账 (docstatus=1)</StatusBadge>
                </div>

                <div style={{ fontSize: "0.8125rem", color: "#475569", marginBottom: "0.75rem" }}>
                  入库仓库：<strong>{d.warehouseCode}</strong> · 供应商：{d.supplierName || "未指定"} · 录入来源：{d.draftType}
                </div>

                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
                    <thead>
                      <tr style={{ background: "var(--clinic-color-surface-subtle, #f8fafc)", borderBottom: "1px solid var(--clinic-color-border, #e2e8f0)", textAlign: "left" }}>
                        <th style={{ padding: "0.375rem" }}>#</th>
                        <th style={{ padding: "0.375rem" }}>药品名称</th>
                        <th style={{ padding: "0.375rem" }}>ERP 商品编码</th>
                        <th style={{ padding: "0.375rem" }}>批号</th>
                        <th style={{ padding: "0.375rem" }}>有效期</th>
                        <th style={{ padding: "0.375rem" }}>入库数量</th>
                        <th style={{ padding: "0.375rem" }}>单价</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.lines.map((l, idx) => (
                        <tr key={l.id || idx} style={{ borderBottom: "1px solid var(--clinic-color-border, #e2e8f0)" }}>
                          <td style={{ padding: "0.375rem" }}>{idx + 1}</td>
                          <td style={{ padding: "0.375rem" }}>{l.drugName}</td>
                          <td style={{ padding: "0.375rem" }}><code>{l.erpItemCode}</code></td>
                          <td style={{ padding: "0.375rem" }}>{l.batchId}</td>
                          <td style={{ padding: "0.375rem" }}>{l.expiryDate}</td>
                          <td style={{ padding: "0.375rem" }}><strong>+{l.quantity}</strong> {l.uom}</td>
                          <td style={{ padding: "0.375rem" }}>{l.unitPrice ? `￥${l.unitPrice}` : "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}
