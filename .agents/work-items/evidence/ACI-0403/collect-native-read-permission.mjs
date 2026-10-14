// Operator evidence only. Native permission observations never authorize business writes.
const IDENTITY = "/api/method/frappe.auth.get_logged_user";
const PERMISSIONS = "/api/method/frappe.client.get_doc_permissions";
const HAS_READ = "/api/method/frappe.client.has_permission";
const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);
const bit = (v) => v === true || v === false || v === 0 || v === 1;
export async function collectNativeReadPermission(
  input,
  env,
  fetchImpl = fetch,
) {
  if (
    !isObject(input?.scope) ||
    Object.keys(input.scope).sort().join() !== "clinic,tenant" ||
    input.scope.tenant !== env.CLINIC_ERP_TENANT_ID ||
    input.scope.clinic !== env.CLINIC_ERP_CLINIC_ID ||
    !input.scope.tenant ||
    !input.scope.clinic ||
    !Array.isArray(input.items) ||
    input.items.length !== 3 ||
    new Set(input.items.map((x) => x.item_code)).size !== 3 ||
    input.items.some(
      (x) =>
        typeof x.item_code !== "string" ||
        !x.item_code ||
        typeof x.stock_uom !== "string" ||
        !x.stock_uom,
    ) ||
    typeof input.subject_user !== "string" ||
    !input.subject_user ||
    ["Administrator", "Guest"].includes(input.subject_user) ||
    !input.correlation_id ||
    !env.ERPNEXT_INVENTORY_API_KEY ||
    !env.ERPNEXT_INVENTORY_API_SECRET ||
    !/^[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(env.ERPNEXT_SITE_HOST || "")
  )
    throw Error("INPUT_OR_ORIGINAL_SCOPE_INVALID");
  const base = new URL(env.ERPNEXT_BASE_URL);
  const privateHost =
    ["127.0.0.1", "localhost", "host.docker.internal"].includes(
      base.hostname,
    ) ||
    /^10\.(?:\d{1,3}\.){2}\d{1,3}$/.test(base.hostname) ||
    /^192\.168\.(?:\d{1,3}\.)\d{1,3}$/.test(base.hostname) ||
    /^172\.(?:1[6-9]|2\d|3[01])\.(?:\d{1,3}\.)\d{1,3}$/.test(base.hostname);
  if (
    !privateHost ||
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
    operation: "ORIGINAL_INVENTORY_NATIVE_ITEM_READ_PERMISSION",
    recorded_at_utc: new Date().toISOString(),
    scope: input.scope,
    correlation_id: input.correlation_id,
    observations: [],
    completed: false,
    Inventory_complete_visibility_proven: false,
    runtime_role_cache_or_merged_hooks_exported: false,
    atomic_snapshot: false,
    business_stock_permission_mutations_requested: 0,
  };
  const headers = {
    Authorization: `token ${env.ERPNEXT_INVENTORY_API_KEY}:${env.ERPNEXT_INVENTORY_API_SECRET}`,
    Host: env.ERPNEXT_SITE_HOST,
    "X-Correlation-Id": input.correlation_id,
  };
  async function get(path, params, operation) {
    const targetPaths = input.items.map(
      (x) => "/api/resource/Item/" + encodeURIComponent(x.item_code),
    );
    const allowed =
      (path === IDENTITY && Object.keys(params).length === 0) ||
      (targetPaths.includes(path) && Object.keys(params).length === 0) ||
      ([PERMISSIONS, HAS_READ].includes(path) &&
        params.doctype === "Item" &&
        input.items.some((x) => x.item_code === params.docname) &&
        Object.keys(params).sort().join() ===
          (path === HAS_READ
            ? "docname,doctype,perm_type"
            : "docname,doctype") &&
        (path !== HAS_READ || params.perm_type === "read"));
    if (!allowed) throw Error("UNAPPROVED_READ_REQUEST");
    const url = new URL(path, base);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const entry = { operation, method: "GET", status: 0 };
    requests.push(entry);
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      entry.status = response.status;
      if (!response.ok)
        return { error: "NATIVE_READ_REFUSED", status: response.status };
      return { body: await response.json(), status: response.status };
    } catch {
      return {
        error: "NATIVE_TRANSPORT_OR_PARSE_FAILURE",
        status: entry.status,
      };
    }
  }
  async function identity(operation) {
    const r = await get(IDENTITY, {}, operation);
    return !r.error && r.body?.message === input.subject_user;
  }
  async function item(target, operation) {
    const r = await get(
      "/api/resource/Item/" + encodeURIComponent(target.item_code),
      {},
      operation,
    );
    const x = r.body?.data;
    return (
      !r.error &&
      isObject(x) &&
      x.name === target.item_code &&
      x.doctype === "Item" &&
      x.item_code === target.item_code &&
      x.stock_uom === target.stock_uom &&
      x.disabled === 0 &&
      x.custom_ai_clinic_tenant_id === input.scope.tenant &&
      x.custom_ai_clinic_clinic_id === input.scope.clinic
    );
  }
  function finish(error) {
    if (error) result.error = error;
    result.requests = requests;
    result.finished_at_utc = new Date().toISOString();
    return result;
  }
  if (!(await identity("ORIGINAL_IDENTITY_BEFORE")))
    return finish("ORIGINAL_IDENTITY_NOT_VERIFIED");
  result.original_subject_user = input.subject_user;
  for (const target of input.items)
    if (!(await item(target, "ITEM_SCOPE_BEFORE")))
      return finish("ITEM_SCOPE_OR_BASIS_BEFORE_INVALID");
  for (const target of input.items) {
    const p = await get(
      PERMISSIONS,
      { doctype: "Item", docname: target.item_code },
      "NATIVE_EVALUATED_DOCUMENT_PERMISSIONS",
    );
    const a = await get(
      HAS_READ,
      { doctype: "Item", docname: target.item_code, perm_type: "read" },
      "NATIVE_HAS_READ_PERMISSION",
    );
    const permissions = p.body?.message?.permissions;
    const has = a.body?.message?.has_permission;
    const row = {
      item_code: target.item_code,
      stock_uom: target.stock_uom,
      permissions_http: p.status,
      has_read_http: a.status,
    };
    if (
      p.error ||
      a.error ||
      !isObject(permissions) ||
      !bit(permissions.read) ||
      !bit(permissions.select) ||
      typeof has !== "boolean"
    )
      row.error = p.error || a.error || "PERMISSION_RESPONSE_INVALID";
    else {
      row.evaluated_read = Boolean(permissions.read);
      row.evaluated_select = Boolean(permissions.select);
      row.has_read_permission = has;
      row.read_results_match = row.evaluated_read === has;
      if (!row.read_results_match)
        row.error = "NATIVE_READ_PREDICATES_DISAGREE";
    }
    result.observations.push(row);
  }
  for (const target of input.items)
    if (!(await item(target, "ITEM_SCOPE_AFTER")))
      return finish("ITEM_SCOPE_OR_BASIS_AFTER_INVALID");
  if (!(await identity("ORIGINAL_IDENTITY_AFTER")))
    return finish("ORIGINAL_IDENTITY_AFTER_NOT_VERIFIED");
  result.scope_basis_and_identity_at_recorded_reads_match = true;
  result.completed = !result.observations.some((x) => x.error);
  return finish();
}
