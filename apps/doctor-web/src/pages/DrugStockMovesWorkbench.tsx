import { useState, useEffect } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import { listIntakeDrafts, type IntakeDraft } from "../api/clinic-api";
import { errorMessage, formatDateTime } from "../workspace/ui-helpers";

interface DrugStockMovesWorkbenchProps {
  onNavigatePurchasing?: () => void;
}

export function DrugStockMovesWorkbench({
  onNavigatePurchasing,
}: DrugStockMovesWorkbenchProps = {}) {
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
    <section
      aria-labelledby="stock-moves-title"
      className="stock-moves-workbench"
    >
      <Card title="进货操作回执">
        <p>
          展示最近 20 份进货记录中的入库回执；较早单据请在“采购收货”中翻页查看。
        </p>
        <div className="drug-compliance-banner">
          <strong>证据边界</strong>：这里只展示本地进货草稿的操作记录，不是 ERP
          库存账本。实际过账状态必须从 ERP 单据和 Stock Ledger 独立回读确认。
        </div>

        {error && (
          <div
            className="drug-catalog-error"
            role="alert"
            style={{ marginBottom: "1rem" }}
          >
            <strong>加载库存事务失败</strong>
            <span>{error}</span>
          </div>
        )}

        {loading && <div style={{ padding: "1rem" }}>正在加载库存流水…</div>}

        {!loading && drafts.length === 0 && (
          <div className="empty-state drug-stock-moves-empty">
            <div
              className="empty-icon"
              aria-hidden="true"
              style={{ fontSize: "2.5rem", marginBottom: "0.5rem" }}
            >
              📦
            </div>
            <strong>暂无本地进货操作回执</strong>
            <p>完成采购收货并过账后，操作记录将在此处留存。</p>
            {onNavigatePurchasing && (
              <Button
                variant="secondary"
                onClick={onNavigatePurchasing}
                style={{ marginTop: "0.75rem" }}
              >
                前往采购收货
              </Button>
            )}
          </div>
        )}

        {!loading && drafts.length > 0 && (
          <div
            style={{ display: "flex", flexDirection: "column", gap: "1rem" }}
          >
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
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "0.5rem",
                  }}
                >
                  <div>
                    <strong style={{ fontSize: "1rem", color: "#0f172a" }}>
                      本地记录的 ERP 凭证编号：{d.erpStockEntryId}
                    </strong>
                    <span
                      style={{
                        fontSize: "0.8125rem",
                        color: "#64748b",
                        marginLeft: "0.75rem",
                      }}
                    >
                      过账时间：{formatDateTime(d.updatedAt)}
                    </span>
                  </div>
                  <StatusBadge tone="warning">待 ERP 事实源回读</StatusBadge>
                </div>

                <div
                  style={{
                    fontSize: "0.8125rem",
                    color: "#475569",
                    marginBottom: "0.75rem",
                  }}
                >
                  入库仓库：<strong>{d.warehouseCode}</strong> · 供应商：
                  {d.supplierName || "未指定"} · 录入来源：{d.draftType}
                </div>

                <div style={{ overflowX: "auto" }}>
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
                          background:
                            "var(--clinic-color-surface-subtle, #f8fafc)",
                          borderBottom:
                            "1px solid var(--clinic-color-border, #e2e8f0)",
                          textAlign: "left",
                        }}
                      >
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
                        <tr
                          key={l.id || idx}
                          style={{
                            borderBottom:
                              "1px solid var(--clinic-color-border, #e2e8f0)",
                          }}
                        >
                          <td style={{ padding: "0.375rem" }}>{idx + 1}</td>
                          <td style={{ padding: "0.375rem" }}>{l.drugName}</td>
                          <td style={{ padding: "0.375rem" }}>
                            <code>{l.erpItemCode}</code>
                          </td>
                          <td style={{ padding: "0.375rem" }}>{l.batchId}</td>
                          <td style={{ padding: "0.375rem" }}>
                            {l.expiryDate}
                          </td>
                          <td style={{ padding: "0.375rem" }}>
                            <strong>+{l.quantity}</strong> {l.uom}
                          </td>
                          <td style={{ padding: "0.375rem" }}>
                            {l.unitPrice ? `￥${l.unitPrice}` : "-"}
                          </td>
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
