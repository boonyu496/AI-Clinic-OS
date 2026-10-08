import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  getDrug,
  getInventoryStatus,
  listIntakeDrafts,
  scanBarcode,
  searchDrugs,
  type DrugCatalogItem,
  type InventoryStatusSnapshot,
  type ShelfLocationRecord,
} from "../api/clinic-api";
import { errorMessage, formatDateTime } from "../workspace/ui-helpers";
import { DrugCatalogManualDialog } from "./DrugCatalogManualDialog";
import { DrugCatalogImportDialog } from "./DrugCatalogImportDialog";
import { DrugShelfLocationDialog } from "./DrugShelfLocationDialog";
import { DrugShelfLocationsWorkbench } from "./DrugShelfLocationsWorkbench";
import { DrugIntakeWorkbench } from "./DrugIntakeWorkbench";
import { DrugStockMovesWorkbench } from "./DrugStockMovesWorkbench";

function drugStatusLabel(status: DrugCatalogItem["status"]): string {
  return (
    {
      ACTIVE: "在用",
      INACTIVE: "已停用",
      ARCHIVED: "已归档",
    } as const
  )[status];
}

function drugStatusTone(
  status: DrugCatalogItem["status"],
): "success" | "warning" | "neutral" {
  return (
    {
      ACTIVE: "success",
      INACTIVE: "warning",
      ARCHIVED: "neutral",
    } as const
  )[status];
}

function inventoryStatusLabel(
  status: InventoryStatusSnapshot["status"],
): string {
  return (
    {
      IN_STOCK: "有库存（仅状态参考）",
      OUT_OF_STOCK: "缺货（仅状态参考）",
      NOT_TRACKED: "未跟踪库存",
      UNAVAILABLE: "库存状态暂不可用",
    } as const
  )[status];
}

function inventoryStatusTone(
  status: InventoryStatusSnapshot["status"],
): "success" | "warning" | "danger" | "neutral" {
  return (
    {
      IN_STOCK: "success",
      OUT_OF_STOCK: "warning",
      NOT_TRACKED: "neutral",
      UNAVAILABLE: "danger",
    } as const
  )[status];
}

export function DrugCatalogPage() {
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<
    "catalog" | "locations" | "purchasing" | "stock-moves"
  >("catalog");
  const [drugs, setDrugs] = useState<DrugCatalogItem[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string>();
  const [selectedDrug, setSelectedDrug] = useState<DrugCatalogItem>();
  const [detailState, setDetailState] = useState<"idle" | "loading" | "error">(
    "idle",
  );
  const [detailError, setDetailError] = useState<string>();
  const [inventoryStatus, setInventoryStatus] =
    useState<InventoryStatusSnapshot>();
  const [inventoryState, setInventoryState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [inventoryError, setInventoryError] = useState<string>();
  const [scanInput, setScanInput] = useState("");
  const [scanMessage, setScanMessage] = useState<string>();
  const [suggestions, setSuggestions] = useState<DrugCatalogItem[]>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const suggestGen = useRef(0);
  const listboxId = useId();

  // Dialog triggers
  const [manualDrugOpen, setManualDrugOpen] = useState(false);
  const [importDrugOpen, setImportDrugOpen] = useState(false);
  const [shelfEditOpen, setShelfEditOpen] = useState(false);
  const [pendingDraftsCount, setPendingDraftsCount] = useState<number | null>(
    null,
  );

  const [pendingDraftsUnavailable, setPendingDraftsUnavailable] =
    useState(false);
  const [draftListRevision, setDraftListRevision] = useState(0);
  const refreshPendingDrafts = useCallback(
    () => setDraftListRevision((value) => value + 1),
    [],
  );

  async function loadDrugs(search?: string) {
    setState("loading");
    setError(undefined);
    try {
      const result = await searchDrugs(search);
      setDrugs(result);
      setState("ready");
    } catch (requestError) {
      setDrugs([]);
      setState("error");
      setError(errorMessage(requestError));
    }
  }

  useEffect(() => {
    void loadDrugs();
  }, []);

  useEffect(() => {
    let active = true;
    setPendingDraftsCount(null);
    setPendingDraftsUnavailable(false);
    void listIntakeDrafts(50, 0)
      .then((items) => {
        if (!active) return;
        const count = items.filter(
          (d) => d.status === "DRAFT" || d.status === "CONFIRMED",
        ).length;
        setPendingDraftsCount(count);
      })
      .catch(() => {
        if (active) {
          setPendingDraftsCount(null);
          setPendingDraftsUnavailable(true);
        }
      });
    return () => {
      active = false;
    };
  }, [section, draftListRevision]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 1) {
      setSuggestions([]);
      setSuggestOpen(false);
      return;
    }
    const gen = ++suggestGen.current;
    const timer = window.setTimeout(() => {
      void searchDrugs(q)
        .then((items) => {
          if (gen !== suggestGen.current) return;
          setSuggestions(items);
          setSuggestOpen(items.length > 0);
        })
        .catch(() => {
          if (gen !== suggestGen.current) return;
          setSuggestions([]);
          setSuggestOpen(false);
        });
    }, 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  async function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    suggestGen.current += 1;
    setSuggestOpen(false);
    setSelectedDrug(undefined);
    setDetailError(undefined);
    setDetailState("idle");
    setInventoryStatus(undefined);
    setInventoryError(undefined);
    setInventoryState("idle");
    await loadDrugs(query.trim() || undefined);
  }

  function pickSuggestion(drug: DrugCatalogItem) {
    suggestGen.current += 1;
    setQuery(drug.name);
    setSuggestOpen(false);
    void selectDrug(drug.id);
  }

  async function selectDrug(drugId: string) {
    setDetailState("loading");
    setDetailError(undefined);
    setSelectedDrug(undefined);
    setInventoryStatus(undefined);
    setInventoryError(undefined);
    setInventoryState("idle");
    try {
      const result = await getDrug(drugId);
      setSelectedDrug(result);
      setDetailState("idle");
      setInventoryState("loading");
      try {
        const status = await getInventoryStatus(drugId);
        setInventoryStatus(status);
        setInventoryState("ready");
      } catch (requestError) {
        setInventoryState("error");
        setInventoryError(errorMessage(requestError));
      }
    } catch (requestError) {
      setDetailState("error");
      setDetailError(errorMessage(requestError));
    }
  }

  function handleShelfLocationSaved(rec: ShelfLocationRecord) {
    if (selectedDrug && selectedDrug.id === rec.drugId) {
      setSelectedDrug({
        ...selectedDrug,
        shelfLocation: rec.shelfLocation ?? null,
      });
    }
    setDrugs((prev) =>
      prev.map((d) =>
        d.id === rec.drugId
          ? { ...d, shelfLocation: rec.shelfLocation ?? null }
          : d,
      ),
    );
  }

  const unassignedShelfCount = drugs.filter((d) => !d.shelfLocation).length;

  return (
    <section aria-labelledby="drug-catalog-title" className="drug-catalog-page">
      <header className="drug-catalog-page__header">
        <div>
          <p className="eyebrow">药品与库存</p>
          <h2 id="drug-catalog-title">药品目录</h2>
          <p>建立药品资料、记录摆放位置。上传进货清单，核对后确认收货入库。</p>
        </div>
        <div className="drug-header-badges">
          {pendingDraftsCount !== null && pendingDraftsCount > 0 && (
            <button
              type="button"
              className="drug-header-badge drug-header-badge--warning"
              onClick={() => setSection("purchasing")}
              title="仅统计最近 50 条进货记录中的待复核草稿；切换至采购收货"
            >
              <span aria-hidden="true">⚠</span> 最近 50 条：待复核草稿{" "}
              {pendingDraftsCount} 项 →
            </button>
          )}
          {unassignedShelfCount > 0 && (
            <button
              type="button"
              className="drug-header-badge drug-header-badge--neutral"
              onClick={() => setSection("locations")}
              title="切换至库位管理登记摆放位置"
            >
              <span aria-hidden="true">🔘</span> 当前列表：未登记货位{" "}
              {unassignedShelfCount} 种 →
            </button>
          )}
          {pendingDraftsUnavailable && (
            <span role="status">待复核草稿指标暂不可用</span>
          )}
          <StatusBadge tone="neutral">核对后确认入库</StatusBadge>
        </div>
      </header>

      <div role="tablist" aria-label="药品分区" className="drug-catalog-tabbar">
        {(
          [
            ["catalog", "药品资料", "目录与建档"],
            ["locations", "库位管理", "物理位置维护"],
            ["purchasing", "采购收货", "上传清单与入库"],
            ["stock-moves", "库存事务", "入库记录"],
          ] as const
        ).map(([id, label, detail], index, all) => {
          const isActive = section === id;
          return (
            <button
              id={`drug-tab-${id}`}
              role="tab"
              aria-label={label}
              aria-selected={isActive}
              aria-controls={`drug-tabpanel-${id}`}
              tabIndex={isActive ? 0 : -1}
              className={
                isActive
                  ? "drug-catalog-tab drug-catalog-tab--active"
                  : "drug-catalog-tab"
              }
              key={id}
              onClick={() => setSection(id)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  const nextIdx = (index + 1) % all.length;
                  const nextTab = all[nextIdx]![0];
                  setSection(nextTab);
                  document.getElementById(`drug-tab-${nextTab}`)?.focus();
                } else if (e.key === "Home" || e.key === "End") {
                  e.preventDefault();
                  const target = all[e.key === "Home" ? 0 : all.length - 1]![0];
                  setSection(target);
                  document.getElementById(`drug-tab-${target}`)?.focus();
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  const prevIdx = (index - 1 + all.length) % all.length;
                  const prevTab = all[prevIdx]![0];
                  setSection(prevTab);
                  document.getElementById(`drug-tab-${prevTab}`)?.focus();
                }
              }}
              type="button"
            >
              <strong>{label}</strong>
              <span className="drug-catalog-tab__detail" aria-hidden="true">
                {detail}
              </span>
            </button>
          );
        })}
      </div>

      {section === "locations" ? (
        <div
          id="drug-tabpanel-locations"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby="drug-tab-locations"
        >
          <DrugShelfLocationsWorkbench
            onShelfLocationSaved={handleShelfLocationSaved}
          />
        </div>
      ) : section === "purchasing" ? (
        <div
          id="drug-tabpanel-purchasing"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby="drug-tab-purchasing"
        >
          <DrugIntakeWorkbench onDraftListChanged={refreshPendingDrafts} />
        </div>
      ) : section === "stock-moves" ? (
        <div
          id="drug-tabpanel-stock-moves"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby="drug-tab-stock-moves"
        >
          <DrugStockMovesWorkbench
            onNavigatePurchasing={() => setSection("purchasing")}
          />
        </div>
      ) : null}

      {section === "catalog" ? (
        <div
          id="drug-tabpanel-catalog"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby="drug-tab-catalog"
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "1rem",
              flexWrap: "wrap",
              gap: "0.75rem",
            }}
          >
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <Button variant="primary" onClick={() => setManualDrugOpen(true)}>
                + 手动录入药品资料
              </Button>
              <Button
                variant="secondary"
                aria-label="批量建档 (CSV / 已识别文本)"
                onClick={() => setImportDrugOpen(true)}
              >
                批量建档 (Excel / CSV / 文本)
              </Button>
            </div>
          </div>

          <form
            aria-label="药品搜索"
            className="drug-search"
            onSubmit={(event) => void submitSearch(event)}
          >
            <label className="drug-search__field">
              药品名称、通用名或别名
              <input
                aria-autocomplete="list"
                aria-controls={listboxId}
                aria-expanded={suggestOpen}
                autoComplete="off"
                name="drug-search"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setSuggestOpen(false);
                  }
                }}
                placeholder="例如：阿莫西林或拼音 amxl"
                role="combobox"
                type="search"
                value={query}
              />
              {suggestOpen && suggestions.length > 0 ? (
                <ul
                  className="drug-search__suggestions"
                  id={listboxId}
                  role="listbox"
                >
                  {suggestions.map((drug) => (
                    <li key={drug.id} role="presentation">
                      <button
                        className="drug-search__suggestion"
                        onClick={() => pickSuggestion(drug)}
                        role="option"
                        type="button"
                      >
                        <strong>
                          {drug.name}
                          {drug.genericName ? ` / ${drug.genericName}` : ""}
                        </strong>
                        <span>
                          {drug.specification ?? "规格未记录"} ·{" "}
                          {drug.dosageForm ?? "剂型未记录"} ·{" "}
                          {drug.manufacturer ?? drug.brandName ?? "厂家未记录"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </label>
            <Button
              disabled={state === "loading"}
              type="submit"
              variant="primary"
            >
              {state === "loading" ? "正在查询…" : "搜索药品"}
            </Button>
          </form>

          <form
            aria-label="HID 扫码"
            className="drug-search"
            onSubmit={(event) => {
              event.preventDefault();
              setScanMessage(undefined);
              void scanBarcode(scanInput, "DRUG_LOOKUP")
                .then((scan) => {
                  if (scan.outcome === "MATCHED" && scan.candidates[0]) {
                    setScanMessage(
                      `扫码命中候选 ${scan.candidates[0].displayName}。不会自动发药或收费。`,
                    );
                    void selectDrug(scan.candidates[0].drugId);
                    return;
                  }
                  if (scan.outcome === "AMBIGUOUS") {
                    setScanMessage(
                      "条码对应多条目录，请人工选择。不会自动发药。",
                    );
                    return;
                  }
                  setScanMessage("未识别该条码，可以重新扫描。");
                })
                .catch((requestError) => {
                  setScanMessage(errorMessage(requestError));
                });
            }}
          >
            <label>
              HID 扫码枪输入
              <input
                autoComplete="off"
                name="barcode-scan"
                onChange={(event) => setScanInput(event.target.value)}
                placeholder="将扫码枪对准后回车"
                value={scanInput}
              />
            </label>
            <Button type="submit">查找条码</Button>
          </form>
          {scanMessage && <p role="status">{scanMessage}</p>}

          {error && (
            <section className="drug-catalog-error" role="alert">
              <strong>药品目录暂不可用</strong>
              <span>{error}</span>
            </section>
          )}

          <section className="drug-catalog-layout">
            <Card className="drug-catalog-list-card" title="药品列表">
              {state === "loading" && (
                <div className="drug-catalog-loading" role="status">
                  正在加载药品目录…
                </div>
              )}
              {state === "ready" && drugs.length === 0 && (
                <div className="empty-state empty-state--compact">
                  <span aria-hidden="true" className="empty-check">
                    ·
                  </span>
                  <strong>
                    {query.trim() ? "未找到匹配药品" : "尚未建立药品目录"}
                  </strong>
                  <p>
                    {query.trim()
                      ? "请调整关键词后重试。"
                      : "当前诊所尚无可读取的本地药品目录数据。"}
                  </p>
                </div>
              )}
              {state === "ready" && drugs.length > 0 && (
                <ul className="drug-catalog-list">
                  {drugs.map((drug) => {
                    const isSelected = selectedDrug?.id === drug.id;
                    return (
                      <li
                        key={drug.id}
                        className={isSelected ? "is-selected" : undefined}
                        onClick={() => void selectDrug(drug.id)}
                      >
                        <div>
                          <strong>{drug.name}</strong>
                          <span>
                            {drug.specification ?? "规格未记录"} ·{" "}
                            {drug.dosageForm ?? "剂型未记录"}
                          </span>
                          <span>
                            摆放货位：
                            {drug.shelfLocation ? (
                              <strong>{drug.shelfLocation}</strong>
                            ) : (
                              <span style={{ color: "#94a3b8" }}>未登记</span>
                            )}{" "}
                            · 来源：
                            {drug.sourceSystem === "LOCAL_MVP"
                              ? "本地 MVP 目录"
                              : drug.sourceSystem}{" "}
                            · 更新于：{formatDateTime(drug.updatedAt)}
                          </span>
                        </div>
                        <div className="drug-catalog-list__actions">
                          <StatusBadge tone={drugStatusTone(drug.status)}>
                            {drugStatusLabel(drug.status)}
                          </StatusBadge>
                          <Button
                            onClick={(e) => {
                              e.stopPropagation();
                              void selectDrug(drug.id);
                            }}
                            variant="quiet"
                          >
                            查看详情
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <Card className="drug-catalog-detail-card" title="药品详情">
              {detailState === "loading" && (
                <div className="drug-catalog-loading" role="status">
                  正在加载药品详情…
                </div>
              )}
              {detailState === "error" && (
                <div className="drug-catalog-error" role="alert">
                  <strong>无法读取药品详情</strong>
                  <span>{detailError}</span>
                </div>
              )}
              {detailState === "idle" && !selectedDrug && (
                <div className="empty-state empty-state--compact">
                  <span aria-hidden="true" className="empty-icon">
                    ·
                  </span>
                  <strong>选择一个药品查看详情</strong>
                  <p>详情仅展示目录信息，不包含库存、处方、发药或临床推荐。</p>
                </div>
              )}
              {detailState === "idle" && selectedDrug && (
                <section
                  aria-label={`${selectedDrug.name}详情`}
                  className="drug-catalog-detail"
                >
                  <div className="drug-catalog-detail__header">
                    <div className="drug-catalog-detail__title">
                      <h3>{selectedDrug.name}</h3>
                      <p>{selectedDrug.genericName ?? "通用名未记录"}</p>
                    </div>
                    <div className="drug-catalog-detail__header-actions">
                      <StatusBadge tone={drugStatusTone(selectedDrug.status)}>
                        状态：{drugStatusLabel(selectedDrug.status)}
                      </StatusBadge>
                      <Button
                        variant="secondary"
                        onClick={() => setShelfEditOpen(true)}
                        style={{
                          padding: "0.25rem 0.625rem",
                          fontSize: "0.8125rem",
                        }}
                      >
                        修改货位
                      </Button>
                    </div>
                  </div>
                  <dl className="drug-catalog-detail__meta">
                    <div>
                      <dt>规格</dt>
                      <dd>{selectedDrug.specification ?? "未记录"}</dd>
                    </div>
                    <div>
                      <dt>剂型</dt>
                      <dd>{selectedDrug.dosageForm ?? "未记录"}</dd>
                    </div>
                    <div>
                      <dt>分类</dt>
                      <dd>{selectedDrug.category ?? "未分类"}</dd>
                    </div>
                    <div>
                      <dt>基础库存单位</dt>
                      <dd>{selectedDrug.baseStockUnit}</dd>
                    </div>
                    <div>
                      <dt>摆放货位</dt>
                      <dd>
                        {selectedDrug.shelfLocation ? (
                          <strong className="shelf-location-value">
                            {selectedDrug.shelfLocation}
                          </strong>
                        ) : (
                          <StatusBadge tone="neutral">未登记</StatusBadge>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>来源</dt>
                      <dd>
                        {selectedDrug.sourceSystem === "LOCAL_MVP"
                          ? "本地 MVP 目录"
                          : selectedDrug.sourceSystem}
                      </dd>
                    </div>
                    <div>
                      <dt>更新时间</dt>
                      <dd>{formatDateTime(selectedDrug.updatedAt)}</dd>
                    </div>
                  </dl>
                  <p
                    style={{
                      fontSize: "0.75rem",
                      color: "var(--clinic-color-text-secondary, #64748b)",
                      margin: "0.25rem 0 1rem 0",
                    }}
                  >
                    物理摆放位置仅用于日常找药；未登记不阻塞发药或进货，ERP
                    仓库负责账面余额。
                  </p>
                  <section
                    aria-label="库存状态（信息参考）"
                    className="drug-catalog-inventory-status"
                  >
                    <h4>库存状态（信息参考）</h4>
                    {inventoryState === "loading" && (
                      <div className="drug-catalog-loading" role="status">
                        正在读取库存状态…
                      </div>
                    )}
                    {inventoryState === "error" && (
                      <div className="drug-catalog-error" role="alert">
                        <strong>库存状态暂不可用</strong>
                        <span>{inventoryError}</span>
                      </div>
                    )}
                    {inventoryState === "ready" && inventoryStatus && (
                      <>
                        <StatusBadge
                          tone={inventoryStatusTone(inventoryStatus.status)}
                        >
                          {inventoryStatusLabel(inventoryStatus.status)}
                        </StatusBadge>
                        <dl>
                          <div>
                            <dt>状态来源</dt>
                            <dd>
                              {inventoryStatus.source?.label ??
                                "未接入库存来源"}
                            </dd>
                          </div>
                          <div>
                            <dt>源数据更新时间</dt>
                            <dd>
                              {inventoryStatus.sourceUpdatedAt
                                ? formatDateTime(
                                    inventoryStatus.sourceUpdatedAt,
                                  )
                                : "无源数据"}
                            </dd>
                          </div>
                        </dl>
                      </>
                    )}
                    <p className="drug-catalog-detail__notice">
                      库存状态仅说明是否存在可读的运营状态信息，不构成临床建议、患者适用性判断、处方依据、发药确认、库存预留或实时库存承诺。请按独立的临床与发药流程完成确认。
                    </p>
                  </section>
                  <p className="drug-catalog-detail__notice">
                    目录状态仅供药品识别，不构成患者适用性、处方、发药或库存可用性判断。
                  </p>
                  <details className="drug-danger-zone">
                    <summary>停用或归档管理（受控操作）</summary>
                    <div className="drug-danger-zone__body">
                      <p>
                        若此药品不再采购或使用，可在 ERPNext
                        主数据中停用或归档。严禁在系统内直接硬删除已有业务历史的药品档案。
                      </p>
                      <div className="drug-danger-zone__actions">
                        <Button
                          variant="quiet"
                          disabled
                          title="药品状态受 ERPNext 事实源统一管控，诊所前端不单向篡改"
                        >
                          停用此药品（需 ERP 管理权限）
                        </Button>
                      </div>
                    </div>
                  </details>
                </section>
              )}
            </Card>
          </section>
        </div>
      ) : null}

      {/* Dialogs */}
      <DrugCatalogManualDialog
        open={manualDrugOpen}
        onClose={() => setManualDrugOpen(false)}
        onCreated={(newDrug) => {
          void loadDrugs().then(() => void selectDrug(newDrug.id));
        }}
      />

      <DrugCatalogImportDialog
        open={importDrugOpen}
        onClose={() => setImportDrugOpen(false)}
        onImported={() => {
          void loadDrugs();
        }}
      />

      {selectedDrug && (
        <DrugShelfLocationDialog
          open={shelfEditOpen}
          drugId={selectedDrug.id}
          drugName={selectedDrug.name}
          initialLocation={selectedDrug.shelfLocation}
          onClose={() => setShelfEditOpen(false)}
          onSaved={handleShelfLocationSaved}
        />
      )}
    </section>
  );
}
