import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import { useEffect, useState } from "react";
import {
  confirmClinicDrugErpMapping,
  deactivateClinicDrugErpMapping,
  listClinicDrugErpMappings,
  searchDrugs,
  type DrugCatalogItem,
  type DrugErpMapping,
} from "C:/Temp/c395/apps/doctor-web/src/api/clinic-api";
import { errorMessage } from "C:/Temp/c395/apps/doctor-web/src/workspace/ui-helpers";

const dispensingUnits = [
  "tablet",
  "capsule",
  "drop",
  "puff",
  "mL",
  "patch",
  "unit",
] as const;

export function DrugErpMappingPanel() {
  const [state, setState] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  const [mappings, setMappings] = useState<DrugErpMapping[]>([]);
  const [error, setError] = useState<string>();
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogHits, setCatalogHits] = useState<DrugCatalogItem[]>([]);
  const [catalogItemId, setCatalogItemId] = useState("");
  const [selectedName, setSelectedName] = useState("");
  const [erpItemCode, setErpItemCode] = useState("");
  const [specification, setSpecification] = useState("");
  const [baseStockUnit, setBaseStockUnit] = useState("");
  const [dispensingUnit, setDispensingUnit] =
    useState<(typeof dispensingUnits)[number]>("tablet");
  const [unitConversionVersion, setUnitConversionVersion] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [working, setWorking] = useState(false);

  async function refresh() {
    const rows = await listClinicDrugErpMappings();
    setMappings(Array.isArray(rows) ? rows : []);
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
    };
  }, []);

  useEffect(() => {
    const query = catalogQuery.trim();
    if (query.length < 1) {
      setCatalogHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchDrugs(query)
        .then((items) => setCatalogHits(items))
        .catch(() => setCatalogHits([]));
    }, 280);
    return () => window.clearTimeout(timer);
  }, [catalogQuery]);

  return (
    <Card title="临床药品与 ERP 商品映射">
      {state === "loading" && (
        <div className="clinic-admin-loading" role="status">
          正在读取本诊所药品映射…
        </div>
      )}
      {state === "unavailable" && (
        <div className="clinic-admin-unavailable" role="alert">
          <strong>药品映射暂不可用</strong>
          <span>{error}</span>
        </div>
      )}
      {state === "ready" && (
        <>
          <p>
            只能人工确认目录药品 UUID 与 ERP
            商品编码。系统不会按药名或拼音自动绑定。
          </p>
          <ul className="clinic-admin-staff-list">
            {(mappings ?? []).length === 0 ? (
              <li>尚无已确认映射。</li>
            ) : (
              (mappings ?? []).map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>{item.erpItemCode}</strong>
                    <span>目录 {item.catalogItemId}</span>
                    <span>
                      {item.specification} · {item.status} · v
                      {item.mappingVersion}
                    </span>
                  </div>
                  {item.status === "ACTIVE" ? (
                    <Button
                      disabled={working}
                      onClick={() =>
                        void (async () => {
                          setWorking(true);
                          setError(undefined);
                          try {
                            await deactivateClinicDrugErpMapping(item.id);
                            await refresh();
                          } catch (requestError) {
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
          <form
            className="clinic-admin-scribe-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!acknowledged) return;
              void (async () => {
                setWorking(true);
                setError(undefined);
                try {
                  await confirmClinicDrugErpMapping({
                    catalogItemId,
                    erpItemCode,
                    specification,
                    baseStockUnit,
                    dispensingUnit,
                    unitConversionVersion,
                    humanConfirmedUniqueMapping: true,
                  });
                  setAcknowledged(false);
                  await refresh();
                } catch (requestError) {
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
                value={catalogQuery}
                onChange={(event) => setCatalogQuery(event.target.value)}
              />
            </label>
            {catalogHits.length > 0 ? (
              <ul>
                {catalogHits.map((drug) => (
                  <li key={drug.id}>
                    <Button
                      onClick={() => {
                        setCatalogItemId(drug.id);
                        setSelectedName(drug.name);
                        setSpecification(drug.specification ?? specification);
                        setBaseStockUnit(drug.baseStockUnit);
                        setCatalogHits([]);
                      }}
                      type="button"
                    >
                      选择 {drug.name}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
            <p>
              已选目录：{selectedName || "未选择"} ({catalogItemId || "无 UUID"}
              )
            </p>
            <label>
              ERP 商品编码
              <input
                required
                value={erpItemCode}
                onChange={(event) => setErpItemCode(event.target.value)}
              />
            </label>
            <label>
              规格快照
              <input
                required
                value={specification}
                onChange={(event) => setSpecification(event.target.value)}
              />
            </label>
            <label>
              基础库存单位
              <input
                required
                value={baseStockUnit}
                onChange={(event) => setBaseStockUnit(event.target.value)}
              />
            </label>
            <label>
              发药单位
              <select
                value={dispensingUnit}
                onChange={(event) =>
                  setDispensingUnit(
                    event.target.value as (typeof dispensingUnits)[number],
                  )
                }
              >
                {dispensingUnits.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
            </label>
            <label>
              单位换算版本
              <input
                required
                value={unitConversionVersion}
                onChange={(event) =>
                  setUnitConversionVersion(event.target.value)
                }
              />
            </label>
            <label className="clinic-admin-scribe-form__check">
              <input
                checked={acknowledged}
                onChange={(event) => setAcknowledged(event.target.checked)}
                type="checkbox"
              />
              我确认这是人工核对后的唯一映射，不是按药名、拼音或相似字符串自动匹配。
            </label>
            {error ? <p role="alert">{error}</p> : null}
            <Button
              disabled={working || !acknowledged || !catalogItemId}
              type="submit"
            >
              确认映射
            </Button>
          </form>
        </>
      )}
    </Card>
  );
}
