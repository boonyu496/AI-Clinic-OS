import React from "react";
import { createRoot } from "react-dom/client";
import { DrugErpMappingPanel } from "C:/Temp/c396r1/apps/doctor-web/src/AppDrugErpMappingPanel.tsx";
import "C:/Temp/c396r1/packages/design-tokens/tokens.css";
import "C:/Temp/c396r1/packages/ui/src/styles.css";
import "C:/Temp/c396r1/apps/doctor-web/src/styles.css";
import "./fixture.css";
const params = new URL(location.href).searchParams;
const mode = params.get("mode") || "正常";
document.documentElement.dataset.fontScale=params.get("font") || "standard";
let saved = mode === "停用存储失败";
let puts = 0, posts = 0;
function recordWrite(method: string) {
 if(method === "PUT") puts++; else posts++;
 const output = document.getElementById("qa-write-count");
 if(output) output.textContent = `合成发送计数：PUT ${puts} / POST ${posts}`;
}
const drug = { id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101", name: "合成药品甲（长名称与长规格走查）", specification: "5mg × 12片/板 × 3板/盒 · 合成规格用于布局验证", manufacturer: "合成厂家", baseStockUnit: "片", inventoryItemCode: "SYNTH-ITEM-A", status: "ACTIVE", sourceSystem: "LOCAL_MVP", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };
const basis = { erpItemCode: "SYNTH-ITEM-A", baseStockUnit: "片", dispensingUnit: "tablet", unitConversionVersion: "erp-item-uom-v2-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG", sourceUnit: "片", factorToBase: "1", confirmationRequired: true };
const mapping = { id: "synthetic-map", catalogItemId: drug.id, specification: drug.specification, ...basis, status: "ACTIVE", mappingVersion: 1, confirmedAt: "2026-10-14T00:00:00Z" };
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
  recordWrite("PUT");
  if (mode === "在途刷新") await new Promise(r => setTimeout(r,30000));
  if (mode === "提交漂移") return json({ error: { code: "DRUG_ERP_UNIT_BASIS_MISMATCH", message: "单位依据已变化，未保存对应。请重新读取并人工核对。" } }, 409);
  if (mode === "保存结果不明") return json({ error: { code: "UNKNOWN", message: "保存回执暂不可核实，请先核对已确认列表，勿重复提交。" } }, 503);
  saved = true; return json({ data: { mapping } });
 }
 if (url.includes("/deactivate")) { recordWrite("POST"); saved = false; return json({ data: { mapping: { ...mapping, status: "INACTIVE" } } }); }
 if (url.endsWith("/drug-erp-mappings")) {
  if (saved && mode === "刷新失败") return json({ error: { code: "UNAVAILABLE", message: "已保存，列表读取暂不可用。" } }, 503);
  return json({ data: { mappings: saved ? [mapping] : [] } });
 }
 return json({ error: { code: "SYNTHETIC_ENDPOINT_NOT_CONFIGURED", message: "仅支持本组件合成走查。" } }, 404);
};
function changeMode(value: string) {
 // Disposable QA fixture reset only; this control does not exist in the product.
 sessionStorage.removeItem("clinic.drug-erp-mapping-write-gate.v1");
 if(value === "存储损坏") sessionStorage.setItem("clinic.drug-erp-mapping-write-gate.v1","{broken");
 params.set("mode",value);location.href="/?"+params.toString();
}
function Fixture() {
 return <main className="qa-fixture"><header className="qa-fixture__toolbar"><strong>合成组件走查 · 非真实诊所验收</strong>
 <label>字号<select defaultValue={params.get("font") || "standard"} onChange={e=>{document.documentElement.dataset.fontScale=e.target.value;params.set("font",e.target.value);history.replaceState(null,"","/?"+params.toString());}}><option value="standard">标准</option><option value="large">大号</option><option value="extra-large">特大</option></select></label>
 <label>重置合成场景<select value={mode} onChange={e=>changeMode(e.target.value)}>{["正常","加载中","空结果","资料缺失","读取失败","提交漂移","刷新失败","保存结果不明","在途刷新","存储损坏","存储写入失败","停用存储失败"].map(m=><option key={m}>{m}</option>)}</select></label>
 <output id="qa-write-count">合成发送计数：PUT 0 / POST 0</output>
 {["存储写入失败","停用存储失败"].includes(mode) && <button onClick={()=>{Storage.prototype.setItem=(window as unknown as {qaNativeSetItem:typeof Storage.prototype.setItem}).qaNativeSetItem;}}>恢复合成浏览器存储</button>}
 </header><DrugErpMappingPanel/></main>;
}
createRoot(document.getElementById("root")!).render(<Fixture/>);

