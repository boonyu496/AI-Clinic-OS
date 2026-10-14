// Operator evidence only. This tool does not authorize inventory changes.
export const queries = [
  {
    key: "sle_all",
    doctype: "Stock Ledger Entry",
    fields: ["name", "item_code", "stock_uom", "is_cancelled"],
  },
  {
    key: "sle_cancelled",
    doctype: "Stock Ledger Entry",
    fields: ["name", "item_code", "stock_uom", "is_cancelled"],
    extra: [["is_cancelled", "=", 1]],
  },
  {
    key: "bin",
    doctype: "Bin",
    fields: [
      "name",
      "item_code",
      "stock_uom",
      "reserved_qty",
      "ordered_qty",
      "indented_qty",
      "planned_qty",
    ],
  },
  {
    key: "reservation",
    doctype: "Stock Reservation Entry",
    fields: ["name", "item_code", "stock_uom", "docstatus", "status"],
  },
  {
    key: "sales_order",
    doctype: "Sales Order",
    child: "Sales Order Item",
    fields: ["name", "docstatus", "status"],
  },
  {
    key: "purchase_order",
    doctype: "Purchase Order",
    child: "Purchase Order Item",
    fields: ["name", "docstatus", "status"],
  },
  {
    key: "material_request",
    doctype: "Material Request",
    child: "Material Request Item",
    fields: ["name", "docstatus", "status"],
  },
];
export function classifyVisible(result) {
  if (result.error)
    return {
      state: "UNVERIFIED",
      reason: result.error,
      complete_history_or_reservations_cleared: false,
    };
  if (
    !Number.isInteger(result.visible_count) ||
    result.visible_count < 0 ||
    result.visible_count !== result.rows.length
  )
    return {
      state: "UNVERIFIED",
      reason: "COUNT_LIST_MISMATCH",
      complete_history_or_reservations_cleared: false,
    };
  return {
    state: result.rows.length
      ? "VISIBLE_ROWS_PRESENT"
      : "VISIBLE_EMPTY_NOT_GLOBAL_ABSENCE",
    reason: "PERMISSION_FILTERED_NON_ATOMIC_OBSERVATION",
    complete_history_or_reservations_cleared: false,
  };
}
export async function collectCoverage(input, env, fetchImpl = fetch) {
  if (
    !input?.scope?.tenant ||
    !input.scope.clinic ||
    input.scope.tenant !== env.CLINIC_ERP_TENANT_ID ||
    input.scope.clinic !== env.CLINIC_ERP_CLINIC_ID ||
    !Array.isArray(input.items) ||
    input.items.length !== 3 ||
    new Set(input.items.map((x) => x.item_code)).size !== 3 ||
    input.items.some((x) => !x.item_code || !x.stock_uom) ||
    !input.correlation_id ||
    !env.ERPNEXT_INVENTORY_API_KEY ||
    !env.ERPNEXT_INVENTORY_API_SECRET
  )
    throw Error("INPUT_OR_SCOPE_INVALID");
  const headers = {
    Authorization: `token ${env.ERPNEXT_INVENTORY_API_KEY}:${env.ERPNEXT_INVENTORY_API_SECRET}`,
    Host: env.ERPNEXT_SITE_HOST,
    "X-Correlation-Id": input.correlation_id,
  };
  const requests = [];
  async function read(path, params, operation) {
    const url = new URL(path, env.ERPNEXT_BASE_URL);
    for (const [k, v] of Object.entries(params))
      url.searchParams.set(
        k,
        typeof v === "object" ? JSON.stringify(v) : String(v),
      );
    try {
      const r = await fetchImpl(url, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(10000),
      });
      requests.push({ operation, method: "GET", status: r.status });
      if (!r.ok) return { error: "HTTP_REFUSAL", status: r.status };
      return { body: await r.json(), status: r.status };
    } catch {
      requests.push({ operation, method: "GET", status: 0 });
      return { error: "TRANSPORT_OR_PARSE_FAILURE", status: 0 };
    }
  }
  const targets = [];
  for (const item of input.items) {
    const check = await read(
      "/api/resource/Item/" + encodeURIComponent(item.item_code),
      {},
      "ITEM_SCOPE_CHECK",
    );
    const doc = check.body?.data;
    if (
      check.error ||
      !doc ||
      doc.name !== item.item_code ||
      doc.item_code !== item.item_code ||
      doc.stock_uom !== item.stock_uom ||
      doc.disabled !== 0 ||
      doc.custom_ai_clinic_tenant_id !== input.scope.tenant ||
      doc.custom_ai_clinic_clinic_id !== input.scope.clinic
    ) {
      targets.push({
        item_code: item.item_code,
        error: check.error || "ITEM_ID_SCOPE_BASIS_INVALID",
        observations: [],
      });
      continue;
    }
    const observations = [];
    for (const q of queries) {
      const filters = [
        [q.child || q.doctype, "item_code", "=", item.item_code],
        ...(q.extra || []).map((x) => [q.doctype, ...x]),
      ];
      const count = await read(
        "/api/method/frappe.client.get_count",
        { doctype: q.doctype, filters },
        q.key + "_COUNT",
      );
      const result = {
        key: q.key,
        doctype: q.doctype,
        filters,
        date_restriction: false,
        cancellation_filter:
          q.key === "sle_cancelled" ? "CANCELLED_ONLY" : "NONE",
        visible_count: count.body?.message,
        count_status: count.status,
        rows: [],
        page_statuses: [],
        scope_basis: q.child
          ? "RELATED_BY_EXACT_SCOPED_ITEM_NOT_PARENT_TENANT_PROOF"
          : "EXACT_SCOPED_ITEM",
      };
      if (
        count.error ||
        !Number.isInteger(result.visible_count) ||
        result.visible_count < 0
      )
        result.error = count.error || "COUNT_ENVELOPE_INVALID";
      if (!result.error) {
        const names = new Set();
        for (let page = 0; page < 10; page++) {
          const r = await read(
            "/api/resource/" + encodeURIComponent(q.doctype),
            {
              filters,
              fields: q.fields,
              order_by: "name asc",
              limit_start: page * 100,
              limit_page_length: 100,
            },
            q.key + "_LIST",
          );
          result.page_statuses.push(r.status);
          if (r.error || !Array.isArray(r.body?.data)) {
            result.error = r.error || "LIST_ENVELOPE_INVALID";
            break;
          }
          const rows = r.body.data;
          if (
            rows.length > 100 ||
            new Set(rows.map((x) => x?.name)).size !== rows.length ||
            rows.some(
              (x) =>
                !x ||
                typeof x.name !== "string" ||
                !x.name ||
                names.has(x.name) ||
                (!q.child &&
                  (x.item_code !== item.item_code ||
                    x.stock_uom !== item.stock_uom)) ||
                (q.key.startsWith("sle") &&
                  (![0, 1].includes(x.is_cancelled) ||
                    (q.key === "sle_cancelled" && x.is_cancelled !== 1))) ||
                ((q.child || q.key === "reservation") &&
                  ![0, 1, 2].includes(x.docstatus)) ||
                (q.key === "bin" &&
                  [
                    "reserved_qty",
                    "ordered_qty",
                    "indented_qty",
                    "planned_qty",
                  ].some((k) => !Number.isFinite(x[k]))),
            )
          ) {
            result.error = "LIST_ID_BASIS_OR_DUPLICATE_INVALID";
            break;
          }
          for (const x of rows) {
            names.add(x.name);
            const saved = Object.fromEntries(q.fields.map((k) => [k, x[k]]));
            result.rows.push(saved);
          }
          if (rows.length < 100) break;
          if (page === 9) result.error = "PAGE_CAP_NOT_COMPLETE";
        }
      }
      result.classification = classifyVisible(result);
      observations.push(result);
    }
    targets.push({
      item_code: item.item_code,
      stock_uom: item.stock_uom,
      item_scope_checked: true,
      observations,
    });
  }
  return {
    operation: "PERMISSION_FILTERED_VISIBLE_HISTORY_RESERVATION_GETS",
    scope: input.scope,
    correlation_id: input.correlation_id,
    recorded_at: new Date().toISOString(),
    targets,
    requests,
    stock_unit_mapping_or_balance_mutations_requested: 0,
    complete_history_or_reservations_cleared: false,
    full_item_docs_or_response_errors_persisted: false,
    atomic_snapshot: false,
  };
}
