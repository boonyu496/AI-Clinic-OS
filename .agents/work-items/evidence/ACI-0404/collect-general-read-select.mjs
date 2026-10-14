// Operator evidence only. General permission predicates never clear record/query scope.
export const targetDocTypes = [
  "Item",
  "Stock Ledger Entry",
  "Bin",
  "Stock Reservation Entry",
  "Sales Order",
  "Purchase Order",
  "Material Request",
  "Company",
  "Warehouse",
  "Server Script",
];
const ID = "/api/method/frappe.auth.get_logged_user";
const HAS = "/api/method/frappe.client.has_permission";
const object = (v) => v && typeof v === "object" && !Array.isArray(v);
export async function collectGeneralReadSelect(input, env, fetchImpl = fetch) {
  if (
    !object(input?.scope) ||
    Object.keys(input.scope).sort().join() !== "clinic,tenant" ||
    !input.scope.tenant ||
    !input.scope.clinic ||
    input.scope.tenant !== env.CLINIC_ERP_TENANT_ID ||
    input.scope.clinic !== env.CLINIC_ERP_CLINIC_ID ||
    !Array.isArray(input.items) ||
    input.items.length !== 3 ||
    new Set(input.items.map((x) => x.item_code)).size !== 3 ||
    input.items.some(
      (x) =>
        !x.item_code ||
        typeof x.item_code !== "string" ||
        !x.stock_uom ||
        typeof x.stock_uom !== "string",
    ) ||
    !input.subject_user ||
    ["Administrator", "Guest"].includes(input.subject_user) ||
    !input.company ||
    !input.warehouse ||
    input.company !== env.ERPNEXT_COMPANY ||
    input.warehouse !== env.ERPNEXT_WAREHOUSE ||
    !input.correlation_id ||
    !env.ERPNEXT_INVENTORY_API_KEY ||
    !env.ERPNEXT_INVENTORY_API_SECRET ||
    !/^[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(env.ERPNEXT_SITE_HOST || "")
  )
    throw Error("ORIGINAL_SCOPE_MAPPING_OR_INPUT_INVALID");
  const base = new URL(env.ERPNEXT_BASE_URL);
  const local =
    ["127.0.0.1", "localhost", "host.docker.internal"].includes(
      base.hostname,
    ) ||
    /^10\.(?:\d{1,3}\.){2}\d{1,3}$/.test(base.hostname) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(base.hostname) ||
    /^172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(base.hostname);
  if (
    !local ||
    base.protocol !== "http:" ||
    base.port !== "8104" ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash
  )
    throw Error("EXISTING_PRIVATE_ERP_ENDPOINT_REQUIRED");
  const requests = [];
  const result = {
    operation: "ORIGINAL_INVENTORY_NATIVE_GENERAL_READ_SELECT_SCOPE",
    scope: input.scope,
    correlation_id: input.correlation_id,
    recorded_at_utc: new Date().toISOString(),
    predicates: [],
    completed: false,
    Inventory_complete_visibility_proven: false,
    record_or_query_filter_scope_verified: false,
    role_cache_or_merged_hook_values_exported: false,
    all_historical_parent_company_verified: false,
    atomic_snapshot: false,
    business_stock_permission_mutations_requested: 0,
  };
  const headers = {
    Authorization: `token ${env.ERPNEXT_INVENTORY_API_KEY}:${env.ERPNEXT_INVENTORY_API_SECRET}`,
    Host: env.ERPNEXT_SITE_HOST,
    "X-Correlation-Id": input.correlation_id,
  };
  const paths = [
    ...input.items.map(
      (x) => "/api/resource/Item/" + encodeURIComponent(x.item_code),
    ),
    "/api/resource/Company/" + encodeURIComponent(input.company),
    "/api/resource/Warehouse/" + encodeURIComponent(input.warehouse),
  ];
  async function get(path, params, operation) {
    if (!(
      ((path === ID || paths.includes(path)) &&
        Object.keys(params).length === 0) ||
      (path === HAS &&
        Object.keys(params).sort().join() === "docname,doctype,perm_type" &&
        params.docname === "" &&
        targetDocTypes.includes(params.doctype) &&
        ["read", "select"].includes(params.perm_type))
    ))
      throw Error("UNAPPROVED_READ_REQUEST");
    const url = new URL(path, base);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const entry = { operation, method: "GET", status: 0 };
    requests.push(entry);
    try {
      const r = await fetchImpl(url, {
        method: "GET",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      entry.status = r.status;
      if (!r.ok) return { error: "NATIVE_READ_REFUSED", status: r.status };
      return { status: r.status, body: await r.json() };
    } catch {
      return {
        status: entry.status,
        error: "NATIVE_TRANSPORT_OR_PARSE_FAILURE",
      };
    }
  }
  function finish(error) {
    if (error) result.error = error;
    result.requests = requests;
    result.finished_at_utc = new Date().toISOString();
    return result;
  }
  async function identity(phase) {
    const r = await get(ID, {}, "ORIGINAL_IDENTITY_" + phase);
    return !r.error && r.body?.message === input.subject_user;
  }
  async function scopeAndMapping(phase) {
    for (const target of input.items) {
      const r = await get(
        "/api/resource/Item/" + encodeURIComponent(target.item_code),
        {},
        "SCOPED_ITEM_" + phase,
      );
      const x = r.body?.data;
      if (
        r.error ||
        !object(x) ||
        x.doctype !== "Item" ||
        x.name !== target.item_code ||
        x.item_code !== target.item_code ||
        x.stock_uom !== target.stock_uom ||
        x.disabled !== 0 ||
        x.custom_ai_clinic_tenant_id !== input.scope.tenant ||
        x.custom_ai_clinic_clinic_id !== input.scope.clinic ||
        !Array.isArray(x.item_defaults) ||
        !x.item_defaults.some((v) => v.company === input.company)
      )
        return false;
    }
    const c = await get(
      "/api/resource/Company/" + encodeURIComponent(input.company),
      {},
      "CONFIGURED_COMPANY_" + phase,
    );
    if (
      c.error ||
      c.body?.data?.doctype !== "Company" ||
      c.body.data.name !== input.company
    )
      return false;
    const w = await get(
      "/api/resource/Warehouse/" + encodeURIComponent(input.warehouse),
      {},
      "CONFIGURED_WAREHOUSE_" + phase,
    );
    const x = w.body?.data;
    if (
      w.error ||
      !object(x) ||
      x.doctype !== "Warehouse" ||
      x.name !== input.warehouse ||
      x.company !== input.company ||
      x.disabled !== 0 ||
      x.is_group !== 0
    )
      return false;
    return true;
  }
  if (!(await identity("BEFORE")))
    return finish("ORIGINAL_IDENTITY_BEFORE_NOT_VERIFIED");
  result.original_subject_user = input.subject_user;
  if (!(await scopeAndMapping("BEFORE")))
    return finish("SCOPE_OR_MAPPING_BEFORE_INVALID");
  for (const doctype of targetDocTypes) {
    const row = {
      doctype,
      docname_mode: "EMPTY_STRING_NATIVE_GENERAL_PREDICATE",
      read_status: 0,
      select_status: 0,
    };
    for (const type of ["read", "select"]) {
      const r = await get(
        HAS,
        { doctype, docname: "", perm_type: type },
        "GENERAL_" + type.toUpperCase() + "_" + doctype,
      );
      row[type + "_status"] = r.status;
      if (r.error || typeof r.body?.message?.has_permission !== "boolean")
        row[type + "_error"] = r.error || "PERMISSION_ENVELOPE_INVALID";
      else row[type] = r.body.message.has_permission;
    }
    result.predicates.push(row);
  }
  if (!(await scopeAndMapping("AFTER")))
    return finish("SCOPE_OR_MAPPING_AFTER_INVALID");
  if (!(await identity("AFTER")))
    return finish("ORIGINAL_IDENTITY_AFTER_NOT_VERIFIED");
  result.scope_basis_and_configured_mapping_at_recorded_reads_match = true;
  result.configured_company = input.company;
  result.configured_warehouse = input.warehouse;
  result.same_original_identity_at_recorded_reads = true;
  result.completed = !result.predicates.some(
    (x) => x.read_error || x.select_error,
  );
  return finish();
}
