import React from "react";
import { createRoot } from "react-dom/client";
import { DrugErpMappingPanel } from "C:/Temp/c395/apps/doctor-web/src/AppDrugErpMappingPanel.tsx";
import "C:/Temp/c395/packages/design-tokens/tokens.css";
import "C:/Temp/c395/packages/ui/src/styles.css";
import "C:/Temp/c395/apps/doctor-web/src/styles.css";
import "./fixture.css";

let mode = "正常";
let saved = false;
const drug = { id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101", name: "合成药品甲（长名称与长规格走查）", specification: "5mg × 12片/板 × 3板/盒 · 合成规格用于布局验证", manufacturer: "合成厂家", baseStockUnit: "片", inventoryItemCode: "SYNTH-ITEM-A", status: "ACTIVE", sourceSystem: "LOCAL_MVP", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };
const basis = { erpItemCode: "SYNTH-ITEM-A", baseStockUnit: "片", dispensingUnit: "tablet", unitConversionVersion: "erp-item-uom-v2-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG", sourceUnit: "片", factorToBase: "1", confirmationRequired: true };
const mapping = { id: "synthetic-map", catalogItemId: drug.id, erpItemCode: drug.inventoryItemCode, specification: drug.specification, ...basis, status: "ACTIVE", mappingVersion: 1, confirmedAt: "2026-10-13T00:00:00Z" };
function json(value: unknown, status = 200) { return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } }); }
window.fetch = async (input, init) => {
 const url = String(input);
 if (mode === "加载中") await new Promise(r => setTimeout(r, 4000));
 if (url.includes("/unit-basis")) {
  if (mode === "资料缺失") return json({ error: { code: "DRUG_CLINICAL_UNIT_PROFILE_NOT_ESTABLISHED", message: "该药品尚缺经确认的临床单位资料，请完善资料后重新读取。" } }, 409);
  if (mode === "读取失败") return json({ error: { code: "DRUG_ERP_UNIT_BASIS_UNAVAILABLE", message: "单位依据暂时无法读取，请检查服务后重试。" } }, 503);
  return json({ data: basis });
 }
 if (url.includes("/v1/drugs")) return json({ data: { drugs: mode === "空结果" ? [] : [drug] } });
 if (url.endsWith("/drug-erp-mappings") && init?.method === "PUT") {
  if (mode === "保存结果不明") return json({ error: { code: "UNKNOWN", message: "保存回执暂不可核实，请先核对已确认列表，勿重复提交。" } }, 503);
  if (mode === "提交漂移") return json({ error: { code: "DRUG_ERP_UNIT_BASIS_MISMATCH", message: "单位依据已变化，未保存对应。请重新读取并人工核对。" } }, 409);
  saved = true; return json({ data: { mapping } });
 }
 if (url.includes("/deactivate")) { saved = false; return json({ data: { mapping: { ...mapping, status: "INACTIVE" } } }); }
 if (url.endsWith("/drug-erp-mappings")) {
  if (saved && mode === "刷新失败") return json({ error: { code: "UNAVAILABLE", message: "已保存，列表读取暂不可用。" } }, 503);
  return json({ data: { mappings: saved ? [mapping] : [] } });
 }
 return json({ error: { code: "SYNTHETIC_ENDPOINT_NOT_CONFIGURED", message: "仅支持本组件合成走查。" } }, 404);
};
function Fixture() {
 const [key, setKey] = React.useState(0);
 return <main className="qa-fixture">
  <header className="qa-fixture__toolbar"><strong>合成组件走查 · 非真实诊所验收</strong>
   <label>字号<select onChange={e => document.documentElement.dataset.fontScale = e.target.value} defaultValue="standard"><option value="standard">标准</option><option value="large">大号</option><option value="extra-large">特大</option></select></label>
   <label>演示场景<select defaultValue="正常" onChange={e => { mode = e.target.value; saved = false; setKey(k => k+1); }}>
    {["正常","加载中","空结果","资料缺失","读取失败","提交漂移","刷新失败","保存结果不明"].map(m => <option key={m}>{m}</option>)}
   </select></label>
  </header><DrugErpMappingPanel key={key}/>
 </main>;
}
createRoot(document.getElementById("root")!).render(<Fixture/>);
