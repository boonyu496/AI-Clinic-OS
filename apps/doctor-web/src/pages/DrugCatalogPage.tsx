import { useEffect, useId, useRef, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  getDrug,
  getInventoryStatus,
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
        shelfLocation: rec.shelfLocation ?? undefined,
      });
    }
    setDrugs((prev) =>
      prev.map((d) =>
        d.id === rec.drugId
          ? { ...d, shelfLocation: rec.shelfLocation ?? undefined }
          : d,
      ),
    );
  }

  return (
    <section aria-labelledby="drug-catalog-title" className="drug-catalog-page">
      <header className="drug-catalog-page__header">
        <div>
          <p className="eyebrow">药品与库存</p>
          <h2 id="drug-catalog-title">药品目录与进货管理</h2>
          <p>
            维护诊所药品主数据、物理摆放货位及进货入库凭证。ERP 仓库为账面库存唯一事实源；所有过账均留存审计日志。
          </p>
        </div>
        <StatusBadge tone="success">主数据与进货维护</StatusBadge>
      </header>

      <div aria-label="药品分区" className="drug-subnav" role="group">
        {(
          [
            ["catalog", "药品资料", "目录与建档"],
            ["locations", "库位管理", "物理位置维护"],
            ["purchasing", "采购收货", "进货过账工作台"],
            ["stock-moves", "库存事务", "ERP批次流水"],
          ] as const
        ).map(([id, label, detail]) => (
          <button
            aria-label={label}
            aria-pressed={section === id}
            className={
              section === id
                ? "drug-subnav__item drug-subnav__item--active"
                : "drug-subnav__item"
            }
            key={id}
            onClick={() => setSection(id)}
            type="button"
          >
            <strong>{label}</strong>
            <span aria-hidden="true">{detail}</span>
          </button>
        ))}
      </div>

      {section === "locations" ? (
        <DrugShelfLocationsWorkbench />
      ) : section === "purchasing" ? (
        <DrugIntakeWorkbench />
      ) : section === "stock-moves" ? (
        <DrugStockMovesWorkbench />
      ) : null}

      {section === "catalog" ? (
        <>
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
              <Button
                variant="primary"
                onClick={() => setManualDrugOpen(true)}
              >
                + 手动录入药品资料
              </Button>
              <Button
                variant="secondary"
                onClick={() => setImportDrugOpen(true)}
              >
                批量建档 (表格 / 拍照识别)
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
                          {drug.brandName ?? "无商品名"}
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
                  {drugs.map((drug) => (
                    <li key={drug.id}>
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
                          onClick={() => void selectDrug(drug.id)}
                          variant="quiet"
                        >
                          查看详情
                        </Button>
                      </div>
                    </li>
                  ))}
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
                  <div className="drug-catalog-detail__title">
                    <div>
                      <h3>{selectedDrug.name}</h3>
                      <p>{selectedDrug.genericName ?? "通用名未记录"}</p>
                    </div>
                    <StatusBadge tone={drugStatusTone(selectedDrug.status)}>
                      状态：{drugStatusLabel(selectedDrug.status)}
                    </StatusBadge>
                  </div>
                  <dl>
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
                      <dd
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.5rem",
                        }}
                      >
                        {selectedDrug.shelfLocation ? (
                          <strong>{selectedDrug.shelfLocation}</strong>
                        ) : (
                          <StatusBadge tone="neutral">未登记</StatusBadge>
                        )}
                        <Button
                          variant="quiet"
                          onClick={() => setShelfEditOpen(true)}
                          style={{
                            padding: "0.125rem 0.5rem",
                            fontSize: "0.75rem",
                          }}
                        >
                          修改货位
                        </Button>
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
                    物理摆放位置仅用于日常找药；未登记不阻塞发药或进货，ERP 仓库负责账面余额。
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
                </section>
              )}
            </Card>
          </section>
        </>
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
