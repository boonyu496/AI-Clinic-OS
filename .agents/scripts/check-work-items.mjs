import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd(), ".agents");
const errors = [];
const hash = /^[a-f0-9]{64}$/;
const principal = /^[A-Za-z][A-Za-z0-9._@/-]{2,127}$/;
const workDir = path.join(ROOT, "work-items");
const templates = path.join(ROOT, "templates");
function load(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    errors.push(`${file}: JSON 无法读取：${e.message}`);
    return null;
  }
}
function checkScope(s, label) {
  if (!s || !["PROJECT", "TENANT", "CLINIC"].includes(s.scope_type)) {
    errors.push(`${label}: scope_type 非法`);
    return;
  }
  if (
    s.scope_type === "PROJECT" &&
    (s.tenant_id !== "GLOBAL" || s.clinic_id !== "GLOBAL")
  )
    errors.push(`${label}: PROJECT 必须 GLOBAL/GLOBAL`);
  if (
    s.scope_type === "TENANT" &&
    (!/^ten_[A-Za-z0-9_-]{3,128}$/.test(s.tenant_id || "") ||
      s.clinic_id !== "GLOBAL")
  )
    errors.push(`${label}: TENANT 非法`);
  if (
    s.scope_type === "CLINIC" &&
    (!/^ten_[A-Za-z0-9_-]{3,128}$/.test(s.tenant_id || "") ||
      !/^cli_[A-Za-z0-9_-]{3,128}$/.test(s.clinic_id || ""))
  )
    errors.push(`${label}: CLINIC 非法`);
}
function checkRef(ref, label) {
  if (!ref?.uri || !hash.test(ref?.integrity_sha256 || ""))
    errors.push(`${label}: 受控引用或哈希非法`);
}
function verifyFileHash(ref, label) {
  if (!ref?.uri?.startsWith("repo://")) return;
  const rel = ref.uri.replace(/^repo:\/\//, "").split("#")[0];
  const abs = path.resolve(process.cwd(), rel);
  if (!fs.existsSync(abs)) {
    errors.push(`${label}: 引用文件不存在 (${rel})`);
    return;
  }
  const buf = fs.readFileSync(abs);
  const actual = crypto.createHash("sha256").update(buf).digest("hex");
  if (actual !== ref.integrity_sha256) {
    errors.push(
      `${label}: 引用哈希不匹配 (${rel})，预期 ${ref.integrity_sha256}，实际 ${actual}`,
    );
  }
}
const onDutyFile = path.resolve(process.cwd(), "AI-ONDUTY.md");
let activeWorkItemId = null;
if (fs.existsSync(onDutyFile)) {
  const onDutyContent = fs.readFileSync(onDutyFile, "utf8");
  const m = onDutyContent.match(/ACI-[0-9]{4}/);
  if (m) activeWorkItemId = m[0];
}
function checkWork(w, label) {
  if (!w) return;
  const required = [
    "schema_version",
    "work_item_id",
    "title",
    "construction_phase",
    "status",
    "risk_level",
    "scope",
    "owner_agent",
    "objective",
    "non_goals",
    "allowed_paths",
    "forbidden_actions",
    "acceptance_criteria",
    "safe_default",
    "implementation_principal",
    "validation_principal",
    "task_request_ref",
    "integrity_sha256",
  ];
  for (const k of required) if (!(k in w)) errors.push(`${label}: 缺少 ${k}`);
  if (w.schema_version !== "2.1.0")
    errors.push(`${label}: schema 版本必须 2.1.0`);
  checkScope(w.scope, `${label}.scope`);
  if (
    !principal.test(w.implementation_principal || "") ||
    !principal.test(w.validation_principal || "")
  )
    errors.push(`${label}: principal 格式非法`);
  if (w.implementation_principal === w.validation_principal)
    errors.push(`${label}: 实施者与验证者不得相同`);
  if (
    [
      "IMPLEMENTED_CANDIDATE",
      "AWAITING_VALIDATION",
      "VALIDATED_CANDIDATE",
      "ACCEPTED",
    ].includes(w.status) &&
    !w.agent_output_ref
  )
    errors.push(`${label}: 实施后状态缺少 agent_output_ref`);
  if (
    ["VALIDATED_CANDIDATE", "ACCEPTED"].includes(w.status) &&
    !w.validation_report_ref
  )
    errors.push(`${label}: 验证后状态缺少 validation_report_ref`);
  if (["HIGH", "CRITICAL"].includes(w.risk_level)) {
    if (!principal.test(w.approval_principal || ""))
      errors.push(`${label}: 高风险缺少 approval_principal`);
    if (!w.human_gate_record)
      errors.push(`${label}: 高风险缺少 human_gate_record`);
    if (
      w.approval_principal === w.implementation_principal ||
      w.approval_principal === w.validation_principal
    )
      errors.push(`${label}: 高风险审批主体不得与实施/验证主体相同`);
  }
  const shouldVerifyContent =
    process.argv.includes("--strict-refs") ||
    Boolean(activeWorkItemId && w.work_item_id === activeWorkItemId);

  for (const k of [
    "task_request_ref",
    "agent_output_ref",
    "validation_report_ref",
    "human_gate_record",
  ]) {
    if (w[k]) {
      checkRef(w[k], `${label}.${k}`);
      if (shouldVerifyContent && w[k].uri?.startsWith("repo://")) {
        verifyFileHash(w[k], `${label}.${k}`);
      }
    }
  }

  if (shouldVerifyContent) {
    if (w.task_request_ref?.uri?.startsWith("repo://")) {
      const trFile = path.resolve(
        process.cwd(),
        w.task_request_ref.uri.replace(/^repo:\/\//, ""),
      );
      if (fs.existsSync(trFile)) {
        const tr = load(trFile);
        if (tr?.scope?.authorization_proof?.proof_ref) {
          verifyFileHash(
            tr.scope.authorization_proof.proof_ref,
            `${label}.task_request.proof_ref`,
          );
        }
        if (Array.isArray(tr?.evidence)) {
          tr.evidence.forEach((e, i) =>
            verifyFileHash(e, `${label}.task_request.evidence[${i}]`),
          );
        }
        if (Array.isArray(tr?.inputs)) {
          tr.inputs.forEach((inp, i) =>
            verifyFileHash(inp, `${label}.task_request.inputs[${i}]`),
          );
        }
      }
    }
    if (w.agent_output_ref?.uri?.startsWith("repo://")) {
      const aoFile = path.resolve(
        process.cwd(),
        w.agent_output_ref.uri.replace(/^repo:\/\//, ""),
      );
      if (fs.existsSync(aoFile)) {
        const ao = load(aoFile);
        if (ao?.scope?.authorization_proof?.proof_ref) {
          verifyFileHash(
            ao.scope.authorization_proof.proof_ref,
            `${label}.agent_output.proof_ref`,
          );
        }
        if (Array.isArray(ao?.evidence)) {
          ao.evidence.forEach((e, i) =>
            verifyFileHash(e, `${label}.agent_output.evidence[${i}]`),
          );
        }
        if (Array.isArray(ao?.artifacts)) {
          ao.artifacts.forEach((a, i) =>
            verifyFileHash(a, `${label}.agent_output.artifacts[${i}]`),
          );
        }
      }
    }
  }

  if (!hash.test(w.integrity_sha256 || ""))
    errors.push(`${label}: integrity_sha256 非法`);
}
function checkReport(r, label) {
  if (!r) return;
  const required = [
    "schema_version",
    "report_id",
    "work_item_id",
    "risk_level",
    "scope",
    "implementation_principal",
    "validation_principal",
    "validation_mode",
    "commit_or_tree_ref",
    "commands",
    "results",
    "coverage",
    "unverified_items",
    "conclusion",
    "evidence",
    "integrity_sha256",
  ];
  for (const k of required) if (!(k in r)) errors.push(`${label}: 缺少 ${k}`);
  if (r.schema_version !== "2.1.0")
    errors.push(`${label}: schema 版本必须 2.1.0`);
  checkScope(r.scope, `${label}.scope`);
  if (r.implementation_principal === r.validation_principal)
    errors.push(`${label}: 实施者与验证者不得相同`);
  if (["HIGH", "CRITICAL"].includes(r.risk_level)) {
    if (!principal.test(r.approval_principal || ""))
      errors.push(`${label}: 高风险缺少 approval_principal`);
    if (
      r.approval_principal === r.implementation_principal ||
      r.approval_principal === r.validation_principal
    )
      errors.push(`${label}: 高风险审批主体不得与实施/验证主体相同`);
  }
  if (!Array.isArray(r.results) || r.results.length === 0)
    errors.push(`${label}: 缺少命令结果`);
  if (
    ["PASS", "CONDITIONAL_PASS"].includes(r.conclusion) &&
    !r.results?.some((x) => x.status === "PASS")
  )
    errors.push(`${label}: 正向结论至少需要一项 PASS`);
  if (!hash.test(r.integrity_sha256 || ""))
    errors.push(`${label}: integrity_sha256 非法`);
}
for (const file of ["work-item.example.json", "validation-report.example.json"])
  if (!fs.existsSync(path.join(templates, file)))
    errors.push(`缺少模板 ${file}`);
checkWork(
  load(path.join(templates, "work-item.example.json")),
  "模板 WorkItem",
);
checkReport(
  load(path.join(templates, "validation-report.example.json")),
  "模板 ValidationReport",
);
if (fs.existsSync(workDir))
  for (const entry of fs.readdirSync(workDir)) {
    if (!entry.endsWith(".json")) continue;
    const work = load(path.join(workDir, entry));
    checkWork(work, `工单 ${entry}`);
  }
for (const rel of ["work-items/README.md", "REPOSITORY-HOST-SETUP.md"])
  if (!fs.existsSync(path.join(ROOT, rel)))
    errors.push(`缺少建设治理文档 ${rel}`);
if (errors.length) {
  console.error("CONSTRUCTION_WORK_ITEMS=FAIL");
  for (const e of errors) console.error(`- ${e}`);
  process.exit(1);
}
console.log("CONSTRUCTION_WORK_ITEMS=PASS");
console.log("mode=CONTROLLED_WORK_ITEMS_AND_CI");
console.log("automatic_runtime=DISABLED");
