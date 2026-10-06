import { useState, useEffect } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import { searchDrugs, type DrugCatalogItem, type ShelfLocationRecord } from "../api/clinic-api";
import { errorMessage, formatDateTime } from "../workspace/ui-helpers";
import { DrugShelfLocationDialog } from "./DrugShelfLocationDialog";

export function DrugShelfLocationsWorkbench() {
  const [query, setQuery] = useState("");
  const [drugs, setDrugs] = useState<DrugCatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [selectedDrug, setSelectedDrug] = useState<DrugCatalogItem | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  async function loadDrugs(search?: string) {
    setLoading(true);
    setError(undefined);
    try {
      const list = await searchDrugs(search);
      setDrugs(list);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDrugs();
  }, []);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    void loadDrugs(query.trim() || undefined);
  }

  function handleOpenEdit(drug: DrugCatalogItem) {
    setSelectedDrug(drug);
    setEditOpen(true);
  }

  function handleSaved(record: ShelfLocationRecord) {
    // Update local state for the drug
    setDrugs((prev) =>
      prev.map((d) =>
        d.id === record.drugId
          ? { ...d, shelfLocation: record.shelfLocation ?? undefined }
          : d,
      ),
    );
  }

  return (
    <section aria-labelledby="shelf-locations-title" className="shelf-locations-workbench">
      <Card
        title="物理货位维护（柜/层/格）"
        style={{ marginBottom: "1rem" }}
      >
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
          <strong>事实源与边界</strong>：物理货位仅供医生与护士日常快速定位查找药品；ERP 仓库仍为库存账面余额与批次出入库的唯一事实源。货位未登记显示为灰字“未登记”，绝不会阻断任何发药核验或采购入库。
        </div>

        <form onSubmit={handleSearch} style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
          <input
            style={{ flex: 1, padding: "0.5rem", borderRadius: 4, border: "1px solid var(--clinic-color-border, #cbd5e1)" }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索药品名称、通用名或拼音…"
          />
          <Button type="submit" variant="primary" disabled={loading}>
            {loading ? "查询中…" : "搜索"}
          </Button>
        </form>

        {error && (
          <div className="drug-catalog-error" role="alert" style={{ marginBottom: "1rem" }}>
            <strong>无法加载药品目录</strong>
            <span>{error}</span>
          </div>
        )}

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
            <thead>
              <tr style={{ background: "var(--clinic-color-surface-subtle, #f8fafc)", borderBottom: "1px solid var(--clinic-color-border, #e2e8f0)", textAlign: "left" }}>
                <th style={{ padding: "0.75rem 0.5rem" }}>药品名称</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>规格 / 剂型</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>基础单位</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>当前物理货位</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>更新时间</th>
                <th style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {drugs.map((drug) => (
                <tr key={drug.id} style={{ borderBottom: "1px solid var(--clinic-color-border, #e2e8f0)" }}>
                  <td style={{ padding: "0.75rem 0.5rem" }}>
                    <strong>{drug.name}</strong>
                    {drug.genericName && (
                      <div style={{ fontSize: "0.75rem", color: "var(--clinic-color-text-secondary, #64748b)" }}>
                        {drug.genericName}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem" }}>
                    {drug.specification ?? "未记录"} · {drug.dosageForm ?? "未记录"}
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem" }}>{drug.baseStockUnit}</td>
                  <td style={{ padding: "0.75rem 0.5rem" }}>
                    {drug.shelfLocation ? (
                      <strong style={{ color: "#0f172a" }}>{drug.shelfLocation}</strong>
                    ) : (
                      <StatusBadge tone="neutral">未登记</StatusBadge>
                    )}
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem", color: "var(--clinic-color-text-secondary, #64748b)" }}>
                    {formatDateTime(drug.updatedAt)}
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>
                    <Button
                      variant="quiet"
                      onClick={() => handleOpenEdit(drug)}
                    >
                      设置 / 修改货位
                    </Button>
                  </td>
                </tr>
              ))}
              {drugs.length === 0 && !loading && (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: "2rem", color: "var(--clinic-color-text-secondary, #64748b)" }}>
                    未找到药品数据
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {selectedDrug && (
        <DrugShelfLocationDialog
          open={editOpen}
          drugId={selectedDrug.id}
          drugName={selectedDrug.name}
          initialLocation={selectedDrug.shelfLocation}
          onClose={() => setEditOpen(false)}
          onSaved={handleSaved}
        />
      )}
    </section>
  );
}
