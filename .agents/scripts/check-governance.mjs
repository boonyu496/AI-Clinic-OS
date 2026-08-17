import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd(), ".agents");
const errors = [];
const expected = new Set([
  "orchestrator",
  "requirements-governance",
  "clinical-domain-data",
  "clinical-safety",
  "integration",
  "api-workflow",
  "doctor-workspace",
  "ai-copilot",
  "iam-audit",
  "verification-release",
  "identity-governance",
  "dispense-financial-reconciliation",
  "agent-runtime-assurance",
]);
const requiredDocs = [
  "README.md",
  "CONTRACTS.md",
  "COMMUNICATION-PROTOCOL.md",
  "AI-CAPABILITY-LEVELS.md",
  "RUNTIME-ENFORCEMENT.md",
  "registry.json",
];
const hashRe = /^[a-f0-9]{64}$/;
const uuidRe =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function loadJson(rel) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
  } catch (error) {
    errors.push(`${rel}: 无法读取 JSON：${error.message}`);
    return null;
  }
}
function requireFields(value, fields, label) {
  if (!value || typeof value !== "object") {
    errors.push(`${label}: 不是对象`);
    return;
  }
  for (const field of fields)
    if (!(field in value)) errors.push(`${label}: 缺少 ${field}`);
}
function checkRef(ref, label) {
  requireFields(
    ref,
    ["kind", "uri", "integrity_sha256", "classification"],
    label,
  );
  if (ref && !hashRe.test(ref.integrity_sha256 || ""))
    errors.push(`${label}: integrity_sha256 非 64 位小写 hex`);
  if (
    ref &&
    !["NO_PATIENT_DATA", "SECURE_REFERENCE_ONLY"].includes(ref.classification)
  )
    errors.push(`${label}: classification 非法`);
}
function checkScope(scope, label) {
  requireFields(
    scope,
    ["scope_type", "tenant_id", "clinic_id", "authorization_proof"],
    label,
  );
  if (!scope) return;
  if (
    scope.scope_type === "PROJECT" &&
    (scope.tenant_id !== "GLOBAL" || scope.clinic_id !== "GLOBAL")
  )
    errors.push(`${label}: PROJECT 必须 GLOBAL/GLOBAL`);
  if (
    scope.scope_type === "TENANT" &&
    (!/^ten_[A-Za-z0-9_-]{3,128}$/.test(scope.tenant_id || "") ||
      scope.clinic_id !== "GLOBAL")
  )
    errors.push(`${label}: TENANT scope 非法`);
  if (
    scope.scope_type === "CLINIC" &&
    (!/^ten_[A-Za-z0-9_-]{3,128}$/.test(scope.tenant_id || "") ||
      !/^cli_[A-Za-z0-9_-]{3,128}$/.test(scope.clinic_id || ""))
  )
    errors.push(`${label}: CLINIC scope 非法`);
  if (!["PROJECT", "TENANT", "CLINIC"].includes(scope.scope_type))
    errors.push(`${label}: scope_type 非法`);
  if (scope.authorization_proof) {
    requireFields(
      scope.authorization_proof,
      ["proof_ref", "issuer", "policy_version", "expires_at", "scope_hash"],
      `${label}.authorization_proof`,
    );
    checkRef(
      scope.authorization_proof.proof_ref,
      `${label}.authorization_proof.proof_ref`,
    );
    if (!hashRe.test(scope.authorization_proof.scope_hash || ""))
      errors.push(`${label}: scope_hash 非法`);
  }
}
function checkApprovalPlan(plan, risk, label) {
  requireFields(plan, ["requirement", "safe_default", "gates"], label);
  if (!plan) return;
  if (
    ![
      "NOT_REQUIRED",
      "REQUIRED_BEFORE_EXECUTION",
      "REQUIRED_BEFORE_ACCEPTANCE",
      "REQUIRED_BEFORE_RELEASE",
    ].includes(plan.requirement)
  )
    errors.push(`${label}: requirement 非法`);
  if (
    ["HIGH", "CRITICAL"].includes(risk) &&
    plan.requirement === "NOT_REQUIRED"
  )
    errors.push(`${label}: 高风险不得 NOT_REQUIRED`);
  if (
    plan.requirement !== "NOT_REQUIRED" &&
    (!Array.isArray(plan.gates) || plan.gates.length === 0)
  )
    errors.push(`${label}: 需要至少一个 Gate`);
  if (
    plan.requirement === "NOT_REQUIRED" &&
    Array.isArray(plan.gates) &&
    plan.gates.length !== 0
  )
    errors.push(`${label}: NOT_REQUIRED 不得携带 Gate`);
}
function checkCommon(msg, label, requireEvidence = true) {
  requireFields(
    msg,
    [
      "schema_version",
      "message_id",
      "work_item_id",
      "producer",
      "correlation_id",
      "causation_id",
      "classification",
      "scope",
    ],
    label,
  );
  if (!msg) return;
  if (msg.schema_version !== "2.0.0")
    errors.push(`${label}: schema_version 必须 2.0.0`);
  for (const field of ["message_id", "correlation_id", "causation_id"])
    if (!uuidRe.test(msg[field] || ""))
      errors.push(`${label}: ${field} 必须是 UUID v4`);
  if (!/^ACI-[0-9]{4,}$/.test(msg.work_item_id || ""))
    errors.push(`${label}: work_item_id 非法`);
  checkScope(msg.scope, `${label}.scope`);
  if (requireEvidence) {
    if (!Array.isArray(msg.evidence) || msg.evidence.length === 0)
      errors.push(`${label}: evidence 至少一项`);
    else msg.evidence.forEach((v, i) => checkRef(v, `${label}.evidence[${i}]`));
  }
}
function checkTask(msg) {
  checkCommon(msg, "TaskRequest");
  requireFields(
    msg,
    [
      "consumer",
      "risk_level",
      "approval_plan",
      "objective",
      "non_goals",
      "allowed_paths",
      "forbidden_actions",
      "inputs",
      "expected_outputs",
      "acceptance_criteria",
      "fallback",
      "integrity_sha256",
    ],
    "TaskRequest",
  );
  if (msg?.message_type !== "TASK_REQUEST")
    errors.push("TaskRequest: message_type 非法");
  checkApprovalPlan(
    msg?.approval_plan,
    msg?.risk_level,
    "TaskRequest.approval_plan",
  );
  if (!hashRe.test(msg?.integrity_sha256 || ""))
    errors.push("TaskRequest: integrity_sha256 非法");
}
function checkOutput(msg) {
  checkCommon(msg, "AgentOutput");
  requireFields(
    msg,
    [
      "consumer",
      "risk_level",
      "approval_plan",
      "claim_status",
      "artifacts",
      "contracts_produced",
      "approval_status",
      "segregation_attestation",
      "integrity_sha256",
    ],
    "AgentOutput",
  );
  checkApprovalPlan(
    msg?.approval_plan,
    msg?.risk_level,
    "AgentOutput.approval_plan",
  );
  if (
    msg?.claim_status === "IMPLEMENTED_CANDIDATE" &&
    ["HIGH", "CRITICAL"].includes(msg?.risk_level) &&
    msg?.approval_status?.state !== "GRANTED"
  )
    errors.push(
      "AgentOutput: 高风险 IMPLEMENTED_CANDIDATE 必须有 GRANTED Gate",
    );
  if (
    msg?.claim_status === "IMPLEMENTED_CANDIDATE" &&
    msg?.segregation_attestation?.separation_status === "CONFLICT_BLOCKED"
  )
    errors.push("AgentOutput: 职责冲突不能 IMPLEMENTED_CANDIDATE");
}
function checkDecision(msg) {
  checkCommon(msg, "DecisionRequest");
  requireFields(
    msg,
    [
      "risk_level",
      "approval_plan",
      "decision_owner_role",
      "question",
      "options",
      "safe_default",
      "deadline_behavior",
      "decision_evidence",
      "integrity_sha256",
    ],
    "DecisionRequest",
  );
  checkApprovalPlan(
    msg?.approval_plan,
    msg?.risk_level,
    "DecisionRequest.approval_plan",
  );
  if (!Array.isArray(msg?.options) || msg.options.length < 2)
    errors.push("DecisionRequest: 需要至少两个选项");
  if (
    !Array.isArray(msg?.decision_evidence) ||
    msg.decision_evidence.length === 0
  )
    errors.push("DecisionRequest: decision_evidence 至少一项");
}
function checkCandidate(msg) {
  requireFields(
    msg,
    [
      "schema_version",
      "message_id",
      "work_item_id",
      "producer",
      "correlation_id",
      "causation_id",
      "classification",
      "scope",
      "capability_level",
      "disposition",
      "content_ref",
      "provenance",
      "uncertainty",
      "approval_status",
      "integrity_sha256",
    ],
    "CandidateEnvelope",
  );
  if (!msg) return;
  const levels = [
    "L0_INFORMATION",
    "L1_SUMMARY",
    "L2_ALERT",
    "L3_CANDIDATE_RECOMMENDATION",
    "L4_PATIENT_SPECIFIC_CLINICAL_CANDIDATE",
  ];
  if (!levels.includes(msg.capability_level))
    errors.push("CandidateEnvelope: L5 或未知能力层必须拒绝");
  checkScope(msg.scope, "CandidateEnvelope.scope");
  if (
    [
      "L3_CANDIDATE_RECOMMENDATION",
      "L4_PATIENT_SPECIFIC_CLINICAL_CANDIDATE",
    ].includes(msg.capability_level) &&
    (!Array.isArray(msg.evidence_cards) ||
      msg.evidence_cards.length === 0 ||
      !msg.safety_assessment_ref)
  )
    errors.push("CandidateEnvelope: L3/L4 必须有证据卡和安全评估");
  if (
    msg.capability_level === "L4_PATIENT_SPECIFIC_CLINICAL_CANDIDATE" &&
    msg.disposition !== "CLINICIAN_CONFIRMATION_REQUIRED"
  )
    errors.push("CandidateEnvelope: L4 必须医生确认");
}
function checkTicket(msg) {
  requireFields(
    msg,
    [
      "schema_version",
      "ticket_id",
      "work_item_id",
      "assigned_agent",
      "execution_principal_ref",
      "implementation_principal_ref",
      "validation_principal_ref",
      "approval_principal_ref",
      "scope",
      "task_request_ref",
      "approval_receipts",
      "allowed_paths",
      "capability_allowlist",
      "expires_at",
      "task_store_ref",
      "audit_sink_ref",
      "integrity_sha256",
    ],
    "ExecutionTicket",
  );
  if (!msg) return;
  checkScope(msg.scope, "ExecutionTicket.scope");
  if (
    !Array.isArray(msg.approval_receipts) ||
    msg.approval_receipts.length === 0
  )
    errors.push("ExecutionTicket: 缺少审批收据");
  const identities = [
    msg.execution_principal_ref?.uri,
    msg.implementation_principal_ref?.uri,
    msg.validation_principal_ref?.uri,
    msg.approval_principal_ref?.uri,
  ];
  if (new Set(identities).size !== identities.length)
    errors.push("ExecutionTicket: 执行/实现/验证/审批身份必须分离");
}

for (const file of requiredDocs)
  if (!fs.existsSync(path.join(ROOT, file))) errors.push(`缺少文档 ${file}`);
const registry = loadJson("registry.json");
if (registry) {
  if (registry.schema_version !== "2.1.0")
    errors.push("registry: schema_version 必须 2.1.0");
  if (registry.status !== "construction_governance_active")
    errors.push("registry: 必须声明 construction_governance_active");
  if (
    registry.runtime_enforcement_status !==
    "DEFERRED__NOT_REQUIRED_FOR_CONSTRUCTION_GOVERNANCE__REQUIRED_BEFORE_AUTONOMOUS_AGENT_EXECUTION"
  )
    errors.push("registry: 自动运行时延后状态不正确");
  const ids = new Set((registry.agents || []).map((a) => a.id));
  if (ids.size !== expected.size || [...expected].some((id) => !ids.has(id)))
    errors.push(`registry: Agent 集不匹配，得到 ${[...ids].join(",")}`);
  for (const id of expected) {
    const card = path.join(ROOT, "agents", `${id}.agent.md`);
    if (!fs.existsSync(card)) errors.push(`缺少 Agent 卡 ${id}`);
  }
  if (
    !registry.write_ownership?.patient_identity_merge ||
    !registry.write_ownership?.dispense_inventory_billing ||
    !registry.write_ownership?.agent_execution
  )
    errors.push("registry: 缺少高风险唯一责任定义");
}
const schemas = [
  "task-request.schema.json",
  "agent-output.schema.json",
  "decision-request.schema.json",
  "ai-candidate-envelope.schema.json",
  "execution-ticket.schema.json",
];
for (const file of schemas) {
  const schema = loadJson(path.join("schemas", file));
  if (!schema) continue;
  if (
    schema[String.fromCharCode(36) + "schema"] !==
    "https://json-schema.org/draft/2020-12/schema"
  )
    errors.push(`${file}: draft 不正确`);
  if (!Array.isArray(schema.required) || !schema.properties)
    errors.push(`${file}: 不是完整 Schema`);
}
checkTask(loadJson(path.join("templates", "task-request.example.json")));
checkOutput(loadJson(path.join("templates", "agent-output.example.json")));
checkDecision(
  loadJson(path.join("templates", "decision-request.example.json")),
);
checkCandidate(
  loadJson(path.join("templates", "ai-candidate-envelope.example.json")),
);
checkTicket(loadJson(path.join("templates", "execution-ticket.example.json")));
const l5 = loadJson(path.join("templates", "l5-rejected-policy.example.json"));
if (
  l5?.expected_policy_result !== "REJECTED_POLICY" ||
  l5?.requested_capability_level !== "L5_FORMAL_MEDICAL_ACTION"
)
  errors.push("L5 反例/拒绝策略不完整");
for (const rel of [
  "README.md",
  "CONTRACTS.md",
  "COMMUNICATION-PROTOCOL.md",
  "AI-CAPABILITY-LEVELS.md",
  "RUNTIME-ENFORCEMENT.md",
]) {
  const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
  if (/(?:sk-[a-z0-9]{16,}|bearer\s+[a-z0-9._-]{16,})/i.test(text))
    errors.push(`${rel}: 疑似含凭据模式`);
}
if (errors.length) {
  console.error("AGENT_GOVERNANCE_CONSTRUCTION=FAIL");
  for (const e of errors) console.error(`- ${e}`);
  process.exit(1);
}
console.log("AGENT_GOVERNANCE_CONSTRUCTION=PASS");
console.log(`agents=${expected.size}`);
console.log("schemas=5");
console.log("mode=CONTROLLED_WORK_ITEMS_AND_CI");
console.log("automatic_runtime=DEFERRED");
