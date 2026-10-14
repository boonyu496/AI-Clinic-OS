// Operator-only evidence collector. No privileged credentials or targets in this file.
// ERP's native document read may record viewed/seen metadata; it never requests
// Item validation, stock posting, unit updates, or an SQL/database connection.
export async function collectNativeHistory(input, env, fetchImpl = fetch) {
  if (
    !input ||
    input.scope?.tenant !== env.CLINIC_ERP_TENANT_ID ||
    input.scope?.clinic !== env.CLINIC_ERP_CLINIC_ID ||
    !input.scope.tenant ||
    !input.scope.clinic ||
    !Array.isArray(input.items) ||
    input.items.length !== 3 ||
    new Set(input.items.map((x) => x.item_code)).size !== 3 ||
    input.items.some((x) => !x.item_code || !x.stock_uom) ||
    !env.ERPNEXT_INVENTORY_API_KEY ||
    !env.ERPNEXT_INVENTORY_API_SECRET
  )
    throw new Error("NATIVE_READ_INPUT_OR_SCOPE_INVALID");
  const results = [];
  for (const target of input.items) {
    const url = new URL("/api/method/frappe.desk.form.load.getdoc", env.ERPNEXT_BASE_URL);
    url.searchParams.set("doctype", "Item");
    url.searchParams.set("name", target.item_code);
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        headers: {
          Authorization: `token ${env.ERPNEXT_INVENTORY_API_KEY}:${env.ERPNEXT_INVENTORY_API_SECRET}`,
          Host: env.ERPNEXT_SITE_HOST,
          "X-Correlation-Id": input.correlation_id,
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        results.push({ item_code: target.item_code, status: response.status, error: "NATIVE_READ_REFUSED" });
        continue;
      }
      const body = await response.json();
      const docs = body?.docs;
      if (!Array.isArray(docs) || docs.length !== 1) {
        results.push({ item_code: target.item_code, status: response.status, error: "NATIVE_DOCUMENT_ENVELOPE_INVALID" });
        continue;
      }
      const doc = docs[0];
      if (
        doc.doctype !== "Item" ||
        doc.name !== target.item_code ||
        doc.item_code !== target.item_code ||
        doc.custom_ai_clinic_tenant_id !== input.scope.tenant ||
        doc.custom_ai_clinic_clinic_id !== input.scope.clinic ||
        doc.stock_uom !== target.stock_uom ||
        doc.disabled !== 0
      ) {
        results.push({ item_code: target.item_code, status: response.status, error: "NATIVE_ITEM_ID_SCOPE_OR_BASIS_INVALID" });
        continue;
      }
      const flag = doc.__onload?.stock_exists;
      if (!Number.isInteger(flag) || ![0, 1].includes(flag)) {
        results.push({ item_code: target.item_code, status: response.status, error: "NATIVE_HISTORY_FLAG_INVALID" });
        continue;
      }
      results.push({
        item_code: target.item_code,
        status: response.status,
        stock_uom: doc.stock_uom,
        scope: input.scope,
        native_stock_exists: flag,
      });
    } catch {
      results.push({ item_code: target.item_code, status: 0, error: "NATIVE_READ_TRANSPORT_OR_PARSE_FAILURE" });
    }
  }
  return {
    operation: "NATIVE_ITEM_ONLOAD_HISTORY_GET",
    scope: input.scope,
    correlation_id: input.correlation_id,
    recorded_at: new Date().toISOString(),
    results,
    stock_unit_mapping_or_balance_mutations_requested: 0,
    native_view_seen_tracking_may_be_recorded: true,
    full_native_response_persisted: false,
    all_history_or_reservations_cleared: false,
  };
}
