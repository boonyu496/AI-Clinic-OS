import "./AppDrugErpMappingPanel.css";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  getDrugErpMappingWriteGate,
  subscribeDrugErpMappingWriteGate,
} from "./api/drug-erp-mapping-write-gate";
import {
  confirmClinicDrugErpMapping,
  ClinicApiError,
  deactivateClinicDrugErpMapping,
  listClinicDrugErpMappings,
  getClinicDrugErpUnitBasis,
  searchDrugs,
  type DrugCatalogItem,
  type DrugErpMapping,
  type DrugErpUnitBasis,
} from "./api/clinic-api";
import { errorMessage } from "./workspace/ui-helpers";

const unitLabels: Record<DrugErpUnitBasis["dispensingUnit"], string> = {
  tablet: "片",
  capsule: "胶囊",
  drop: "滴",
  puff: "喷",
  mL: "毫升",
  patch: "贴",
  unit: "单位",
};

export function DrugErpMappingPanel() {
  const [state, setState] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  const [mappings, setMappings] = useState<DrugErpMapping[]>([]);
  const [listStale, setListStale] = useState(false);
  const [error, setError] = useState<string>();
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogHits, setCatalogHits] = useState<DrugCatalogItem[]>([]);
  const [catalogItemId, setCatalogItemId] = useState("");
  const [selectedName, setSelectedName] = useState("");
  const [erpItemCode, setErpItemCode] = useState("");
  const [specification, setSpecification] = useState("");
  const [basis, setBasis] = useState<DrugErpUnitBasis>();
  const [basisState, setBasisState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [basisError, setBasisError] = useState<string>();
  const [searchState, setSearchState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [searchError, setSearchError] = useState<string>();
  const [savedMessage, setSavedMessage] = useState<string>();
  const [outcomeUnknown, setOutcomeUnknown] = useState(false);
  const writeGate = useSyncExternalStore(
    subscribeDrugErpMappingWriteGate,
    getDrugErpMappingWriteGate,
    getDrugErpMappingWriteGate,
  );
  const writesBlocked =
    outcomeUnknown ||
    (writeGate.phase !== "idle" && !writeGate.retryableBeforeDispatch);
  const basisSequence = useRef(0);
  const listSequence = useRef(0);
  const searchSequence = useRef(0);
  const [acknowledged, setAcknowledged] = useState(false);
  const [working, setWorking] = useState(false);

  async function refresh() {
    const request = ++listSequence.current;
    const rows = await listClinicDrugErpMappings();
    if (request !== listSequence.current) return;
    setMappings(Array.isArray(rows) ? rows : []);
    setListStale(false);
    setState("ready");
  }

  useEffect(() => {
    let active = true;
    void refresh().catch((requestError) => {
      if (!active) return;
      setError(errorMessage(requestError));
      setState("unavailable");
    });
    return () => {
      active = false;
      listSequence.current++;
      basisSequence.current++;
    };
  }, []);

  useEffect(() => {
    const request = ++searchSequence.current;
    const query = catalogQuery.trim();
    if (query.length < 1) {
      setCatalogHits([]);
      setSearchState("idle");
      return;
    }
    setSearchState("loading");
    setSearchError(undefined);
    const timer = window.setTimeout(() => {
      void searchDrugs(query)
        .then((items) => {
          if (request !== searchSequence.current) return;
          setCatalogHits(Array.isArray(items) ? items : []);
          setSearchState("ready");
        })
        .catch((requestError) => {
          if (request !== searchSequence.current) return;
          setCatalogHits([]);
          setSearchState("error");
          setSearchError(errorMessage(requestError));
        });
    }, 280);
    return () => {
      window.clearTimeout(timer);
      searchSequence.current++;
    };
  }, [catalogQuery]);

  function invalidateBasis() {
    basisSequence.current++;
    setBasis(undefined);
    setBasisState("idle");
    setBasisError(undefined);
    setAcknowledged(false);
    setSavedMessage(undefined);
  }

  async function readBasis() {
    const request = ++basisSequence.current;
    setBasis(undefined);
    setBasisError(undefined);
    setAcknowledged(false);
    setBasisState("loading");
    try {
      const result = await getClinicDrugErpUnitBasis(
        catalogItemId,
        erpItemCode.trim(),
      );
      if (request !== basisSequence.current) return;
      setBasis(result);
      setBasisState("ready");
    } catch (requestError) {
      if (request !== basisSequence.current) return;
      setBasisError(errorMessage(requestError));
      setBasisState("error");
    }
  }

  return (
    <Card title="药品与库存商品对应">
      {writeGate.phase !== "idle" && (
        <div className="drug-mapping-error drug-mapping-recovery" role="alert">
          <strong>
            {writeGate.phase === "in-flight"
              ? "对应操作正在处理，请勿重复提交"
              : writeGate.phase === "storage-unavailable"
                ? "恢复记录无法可靠读取或保存，暂不能修改对应"
                : "上次对应操作结果待核实"}
          </strong>
          <p>
            {writeGate.retryableBeforeDispatch
              ? "恢复记录未能保存，本次未发送。请检查浏览器存储后重新读取列表；确认映射前重新读取单位依据并人工核对。下次操作会重新保存并回读恢复记录。"
              : writeGate.phase === "in-flight"
                ? "请等待确切回执。刷新页面后仍会保持保护状态。"
                : "页面刷新不会解锁。当前列表只供核对；没有找到记录，也不能视为原操作失败。请交工程人员按原审计核查后再处理。"}
          </p>
          <Button
            type="button"
            onClick={() =>
              void refresh().catch((e) => {
                setListStale(true);
                setError(errorMessage(e));
              })
            }
          >
            只读核对已确认列表
          </Button>
          {writeGate.nonce && (
            <details>
              <summary>查看核查编号</summary>
              <p>{writeGate.nonce}</p>
              <p>提供给工程人员追查原请求；这不是成功回执。</p>
            </details>
          )}
        </div>
      )}
      {state === "loading" && (
        <div className="clinic-admin-loading" role="status">
          正在读取本诊所药品映射…
        </div>
      )}
      {state === "unavailable" && (
        <div className="clinic-admin-unavailable" role="alert">
          <strong>药品映射暂不可用</strong>
          <span>{error}</span>
          <Button
            type="button"
            onClick={() => {
              setState("loading");
              setError(undefined);
              void refresh().catch((e) => {
                setError(errorMessage(e));
                setState("unavailable");
              });
            }}
          >
            重新读取列表
          </Button>
        </div>
      )}
      {state === "ready" && (
        <>
          <p>
            选择本诊所药品，读取库存单位依据，再人工核对确认。读取依据不会保存对应或改变库存。
          </p>
          <details className="drug-mapping-existing">
            <summary>
              {listStale
                ? "已确认对应（等待刷新）"
                : `已确认对应（${mappings.length}项）`}
            </summary>
            <ul className="clinic-admin-staff-list">
              {listStale ? (
                <li role="status">列表可能已变化，请重新读取当前列表。</li>
              ) : (mappings ?? []).length === 0 ? (
                <li>尚无已确认映射。</li>
              ) : (
                (mappings ?? []).map((item) => (
                  <li key={item.id}>
                    <div>
                      <strong>{item.specification}</strong>
                      <span>
                        {item.status === "ACTIVE" ? "已启用" : "已停用"} · v
                        {item.mappingVersion}
                      </span>
                      <details>
                        <summary>查看技术标识</summary>
                        <span>{item.erpItemCode}</span>
                      </details>
                    </div>
                    {item.status === "ACTIVE" ? (
                      <Button
                        disabled={working || writesBlocked}
                        onClick={() =>
                          void (async () => {
                            setWorking(true);
                            setError(undefined);
                            invalidateBasis();
                            try {
                              await deactivateClinicDrugErpMapping(item.id);
                              setListStale(true);
                              setSavedMessage(
                                "停用已保存。发药时将按当前状态重新核对。",
                              );
                              try {
                                await refresh();
                              } catch {
                                setError(
                                  "停用已保存，但列表暂时无法刷新。请重新读取列表，勿重复停用。",
                                );
                              }
                            } catch (requestError) {
                              setListStale(true);
                              setOutcomeUnknown(
                                !(
                                  requestError instanceof ClinicApiError &&
                                  requestError.code ===
                                    "DRUG_ERP_MAPPING_WRITE_BLOCKED"
                                ),
                              );
                              setError(errorMessage(requestError));
                            } finally {
                              setWorking(false);
                            }
                          })()
                        }
                        type="button"
                      >
                        停用
                      </Button>
                    ) : (
                      <StatusBadge tone="warning">已停用</StatusBadge>
                    )}
                  </li>
                ))
              )}
            </ul>
          </details>
          <form
            className="clinic-admin-scribe-form drug-mapping-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (
                !acknowledged ||
                !basis ||
                basisState !== "ready" ||
                working ||
                writesBlocked ||
                !catalogItemId ||
                !specification.trim()
              )
                return;
              void (async () => {
                setWorking(true);
                setError(undefined);
                setSavedMessage(undefined);
                try {
                  await confirmClinicDrugErpMapping({
                    catalogItemId,
                    erpItemCode: erpItemCode.trim(),
                    specification: specification.trim(),
                    baseStockUnit: basis.baseStockUnit,
                    dispensingUnit: basis.dispensingUnit,
                    unitConversionVersion: basis.unitConversionVersion,
                    humanConfirmedUniqueMapping: true,
                  });
                  setAcknowledged(false);
                  invalidateBasis();
                  setListStale(true);
                  setSavedMessage(
                    `${selectedName}的对应已保存。发药时仍会重新核对当前单位依据。`,
                  );
                  setCatalogItemId("");
                  setSelectedName("");
                  setErpItemCode("");
                  setSpecification("");
                  try {
                    await refresh();
                  } catch {
                    setError(
                      "对应已保存，但已确认列表暂时无法刷新。请重新读取列表，勿重复提交。",
                    );
                  }
                } catch (requestError) {
                  invalidateBasis();
                  setListStale(true);
                  const definite =
                    requestError instanceof ClinicApiError &&
                    [
                      "VALIDATION_ERROR",
                      "DRUG_ERP_MAPPING_WRITE_BLOCKED",
                      "FORBIDDEN",
                      "UNAUTHORIZED",
                      "DRUG_NOT_FOUND",
                      "DRUG_ERP_UNIT_READER_UNCONFIGURED",
                      "DRUG_ERP_UNIT_BASIS_UNAVAILABLE",
                      "DRUG_ERP_UNIT_BASIS_INVALID",
                      "DRUG_ERP_UNIT_BASIS_SCOPE_MISMATCH",
                      "DRUG_ERP_UNIT_BASIS_STALE",
                      "DRUG_ERP_UNIT_BASIS_MISMATCH",
                      "DRUG_CLINICAL_UNIT_PROFILE_NOT_ESTABLISHED",
                      "DRUG_ERP_CLINICAL_UNIT_NOT_ESTABLISHED",
                      "DRUG_ERP_CLINICAL_UNIT_CONFLICT",
                      "DRUG_ERP_MAPPING_AUDIT_FAILED",
                    ].includes(requestError.code);
                  setOutcomeUnknown(!definite);
                  setError(errorMessage(requestError));
                } finally {
                  setWorking(false);
                }
              })();
            }}
          >
            <label>
              检索本诊所临床药品
              <input
                disabled={working || writesBlocked}
                placeholder="输入药品名称或规格"
                value={catalogQuery}
                onChange={(event) => {
                  invalidateBasis();
                  searchSequence.current++;
                  setCatalogHits([]);
                  setCatalogItemId("");
                  setSelectedName("");
                  setErpItemCode("");
                  setSpecification("");
                  setCatalogQuery(event.target.value);
                }}
              />
            </label>
            {searchState === "loading" && <p role="status">正在检索药品…</p>}
            {searchState === "ready" &&
              catalogHits.length === 0 &&
              catalogQuery.trim() && (
                <p role="status">没有找到匹配药品，请核对名称或更换关键词。</p>
              )}
            {searchState === "error" && (
              <p role="alert">
                药品检索暂不可用：{searchError}。请重新输入关键词重试。
              </p>
            )}
            {catalogHits.length > 0 ? (
              <ul className="drug-mapping-results">
                {catalogHits.map((drug) => (
                  <li key={drug.id}>
                    <Button
                      disabled={working || writesBlocked}
                      onClick={() => {
                        invalidateBasis();
                        searchSequence.current++;
                        setCatalogItemId(drug.id);
                        setSelectedName(drug.name);
                        setSpecification(drug.specification ?? "");
                        setErpItemCode(drug.inventoryItemCode ?? "");
                        setCatalogQuery("");
                        setCatalogHits([]);
                      }}
                      type="button"
                    >
                      选择 {drug.name}
                    </Button>
                    <span>
                      {drug.specification || "规格待补"}
                      {drug.manufacturer ? ` · ${drug.manufacturer}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="drug-mapping-selection">
              <strong>{selectedName || "尚未选择药品"}</strong>
              <span>
                {selectedName
                  ? "请核对名称、规格和库存商品，系统不会按相似名称自动绑定。"
                  : "请从检索结果中明确选择。"}
              </span>
            </div>
            <div className="drug-mapping-fields">
              <label>
                库存商品编码（由目录带入）
                <input
                  disabled={working || writesBlocked}
                  required
                  value={erpItemCode}
                  onChange={(event) => {
                    invalidateBasis();
                    setErpItemCode(event.target.value);
                  }}
                />
              </label>
              <label>
                药品规格（请核对）
                <input
                  disabled={working || writesBlocked}
                  required
                  value={specification}
                  onChange={(event) => {
                    invalidateBasis();
                    setSpecification(event.target.value);
                  }}
                />
              </label>
            </div>
            {specification && (
              <p className="drug-mapping-spec-preview">
                规格核对：{specification}
              </p>
            )}
            <p className="drug-mapping-help">
              已有库存编码由目录带入；缺少编码时由工程准备。库存单位、发药单位和版本由服务端读取，不能手填。
            </p>
            <Button
              type="button"
              disabled={
                working ||
                writesBlocked ||
                basisState === "loading" ||
                !catalogItemId ||
                !erpItemCode.trim()
              }
              onClick={() => void readBasis()}
            >
              {basisState === "loading"
                ? "正在读取单位依据…"
                : basisState === "ready"
                  ? "重新读取单位依据"
                  : "读取单位依据"}
            </Button>
            <section
              className="drug-mapping-basis"
              aria-label="单位依据"
              aria-live="polite"
              aria-busy={basisState === "loading"}
            >
              {basisState === "idle" && (
                <p>先选择药品并读取依据，才可人工确认对应。</p>
              )}
              {basisState === "loading" && (
                <p role="status">
                  正在核对库存与临床发药单位，请稍候。此时不能确认。
                </p>
              )}
              {basisState === "error" && (
                <div role="alert">
                  <strong>单位依据未建立，不能确认对应</strong>
                  <p>{basisError}</p>
                  <p>保留已选药品。完善缺失资料或恢复服务后，可重新读取。</p>
                </div>
              )}
              {basisState === "ready" && basis && (
                <>
                  <StatusBadge tone="warning">
                    依据已读取 · 待人工确认
                  </StatusBadge>
                  <dl className="drug-mapping-facts">
                    <div>
                      <dt>基础库存单位</dt>
                      <dd>{basis.baseStockUnit}</dd>
                    </div>
                    <div>
                      <dt>临床发药单位</dt>
                      <dd>{unitLabels[basis.dispensingUnit]}</dd>
                    </div>
                    <div>
                      <dt>库存换算依据</dt>
                      <dd>
                        1 {basis.sourceUnit} = {basis.factorToBase}{" "}
                        {basis.baseStockUnit}
                      </dd>
                    </div>
                  </dl>
                  <details>
                    <summary>查看技术依据</summary>
                    <dl className="drug-mapping-technical">
                      <dt>目录标识</dt>
                      <dd>{catalogItemId}</dd>
                      <dt>单位版本</dt>
                      <dd>{basis.unitConversionVersion}</dd>
                    </dl>
                  </details>
                </>
              )}
            </section>
            <label className="drug-mapping-confirmation">
              <input
                disabled={working || writesBlocked || basisState !== "ready"}
                checked={acknowledged}
                onChange={(event) => setAcknowledged(event.target.checked)}
                type="checkbox"
              />
              我确认这是人工核对后的唯一映射，不是按药名、拼音或相似字符串自动匹配。
            </label>
            {savedMessage && (
              <p className="drug-mapping-success" role="status">
                {savedMessage}
              </p>
            )}
            {error ? (
              <div className="drug-mapping-error" role="alert">
                <strong>
                  {outcomeUnknown
                    ? "保存结果尚未确认，请勿重复提交"
                    : "请核对当前状态"}
                </strong>
                <p>{error}</p>
                {outcomeUnknown && (
                  <p>
                    请先重新读取已确认列表，核对是否已经保存；若仍不明确，交工程人员处理后再继续。
                  </p>
                )}
                <Button
                  type="button"
                  disabled={working}
                  onClick={() =>
                    void refresh().catch((e) => setError(errorMessage(e)))
                  }
                >
                  重新读取已确认列表
                </Button>
              </div>
            ) : null}
            <Button
              variant="primary"
              disabled={
                working ||
                writesBlocked ||
                !acknowledged ||
                !catalogItemId ||
                !basis ||
                basisState !== "ready" ||
                !specification.trim()
              }
              type="submit"
            >
              {working ? "正在保存对应…" : "确认映射"}
            </Button>
          </form>
        </>
      )}
    </Card>
  );
}
