"""Bind the ACI-0292 repair files to their raw bytes without a commit-SHA cycle."""

import hashlib
import json
from pathlib import Path

import jsonschema

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WORK = ROOT / ".agents" / "work-items"


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def raw_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def self_hash(data: dict) -> str:
    body = {key: value for key, value in data.items() if key != "integrity_sha256"}
    return hashlib.sha256(json.dumps(body, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def write(path: Path, data: dict) -> None:
    data["integrity_sha256"] = self_hash(data)
    path.write_bytes((json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def ref(relative: str, kind: str | None = None) -> dict:
    result = {"uri": f"repo://{relative}", "integrity_sha256": raw_hash(ROOT / relative)}
    if kind:
        result.update(kind=kind, classification="NO_PATIENT_DATA")
    return result


work_path = WORK / "ACI-0292.json"
request_path = WORK / "task-requests" / "ACI-0292.json"
output_path = WORK / "agent-outputs" / "ACI-0292.json"
report_path = WORK / "validation-reports" / "ACI-0292-VR-029201.json"
work = load(HERE / "original-work-item.json")
request = load(HERE / "original-task-request.json")
output = load(HERE / "original-agent-output.json")

extra_paths = [
    "services/integration/src/ports/dispense-verification-repository.ts",
    "services/integration/src/ports/clinical-record-audit-repository.ts",
    "services/integration/src/adapters/dispensing/in-memory-dispense-verification-repository.ts",
    "services/integration/src/database/dispense-verification-repository.ts",
    "services/integration/src/database/dispense-verification-repository.test.ts",
    "services/integration/src/database/clinical-record-audit-repository.ts",
    "services/integration/src/database/clinical-record-audit-repository.test.ts",
    "services/integration/src/routes/stock-posting.test.ts",
    "docs/05-INTEGRATION-CONTRACT.md",
    "docs/09-RBAC-PERMISSIONS.md",
    "docs/10-AUDIT-SPEC.md",
]
work["allowed_paths"] = list(dict.fromkeys(work["allowed_paths"] + extra_paths))
work["implementation_principal"] = "codex@host"

request["consumer"] = "integration"
request["allowed_paths"] = work["allowed_paths"]
request["forbidden_actions"] = work["forbidden_actions"]
request["acceptance_criteria"] = work["acceptance_criteria"]
request["evidence"] = [
    {**ref(".agents/work-items/human-gates/G0-02-OWNER-POLICY-RULING.json", "approval_receipt"),
     "note": "Original G0-02 owner policy ruling"},
    {**ref(".agents/work-items/evidence/ACI-0292-VR-029201/original-aci0291-approval.json", "external_receipt"),
     "note": "Raw historical owner acceptance AP-029101; nested historical refs require their own review"},
]
request["inputs"] = [
    {**ref("docs/05-INTEGRATION-CONTRACT.md", "contract"), "note": "Dispense and stock posting API boundary"},
    {**ref("docs/adr/ADR-015-DISPENSE-VERIFICATION-AND-SOLO-NURSE-SECOND-CHECK.md", "decision"), "note": "Dispense policy"},
    {**ref("docs/adr/ADR-016-STOCK-POSTING-AND-ERP-FHIR-IDEMPOTENT-SEAM.md", "decision"), "note": "Stock posting seam"},
]
request["expected_outputs"] = ["dispense_verification_records", "fefo_matched_allocation_records", "VR-029201"]
request["fallback"] = "任何映射、扫码、审计或批次证据不足时停止发药核验，保留原幂等键并人工核对。"
write(request_path, request)
work["task_request_ref"] = ref(".agents/work-items/task-requests/ACI-0292.json")

output.pop("status", None)
output["message_id"] = "0292b002-2026-4292-b292-000000000002"
output["causation_id"] = "0292b001-2026-4292-b292-000000000001"
output["producer"] = "integration"
output["summary"] = (
    "ACI-0292 原交付经 VR-029201 字节冻结预检判定 FAIL。codex@host 在隔离工作树返修："
    "扫码编码精确匹配、错码/歧义 409、逐行短期服务端签名凭据及前端显式扫码；"
    "核验和成功审计同事务、结构化证据摘要、敏感读取失败关闭；同键重放主体绑定与提交未知原键只读核对。"
    "返修者定向测试、类型、Lint 自检通过；修复候选尚未由其他 AI 独立验收。"
    "真实 PostgreSQL、ERPNext 包装条码/批次、Medplum/FHIR、OIDC、浏览器/扫码设备 E2E 和生产均 UNVERIFIED。"
    "GO_LIVE_WITHHELD 与 GL-OBS-5DAY 保持，未 merge/push/deploy。"
)
output["evidence"] = [
    {**ref("docs/05-INTEGRATION-CONTRACT.md", "contract"), "note": "Dispense API and safety boundary"},
    {**ref("docs/adr/ADR-015-DISPENSE-VERIFICATION-AND-SOLO-NURSE-SECOND-CHECK.md", "decision"), "note": "Accepted dispense decision"},
    {**ref("docs/adr/ADR-016-STOCK-POSTING-AND-ERP-FHIR-IDEMPOTENT-SEAM.md", "decision"), "note": "Accepted stock posting decision"},
    {**ref("docs/adr/ADR-032-CLINICAL-DRUG-ERP-ITEM-MAPPING.md", "decision"), "note": "Accepted mapping decision"},
    {**ref(".agents/work-items/evidence/ACI-0292-VR-029201/repair-plan.md", "decision"), "note": "Fixed matrix repair contract"},
]
code_paths = [
    "services/integration/src/domain/dispensing.ts",
    "services/integration/src/routes/dispensing.ts",
    "services/integration/src/ports/dispense-verification-repository.ts",
    "services/integration/src/ports/clinical-record-audit-repository.ts",
    "services/integration/src/adapters/dispensing/in-memory-dispense-verification-repository.ts",
    "services/integration/src/database/dispense-verification-repository.ts",
    "services/integration/src/database/clinical-record-audit-repository.ts",
    "apps/doctor-web/src/api/clinic-api.ts",
    "apps/doctor-web/src/AppPrescriptionPanel.tsx",
]
test_paths = [
    "services/integration/src/domain/dispensing.test.ts",
    "services/integration/src/routes/dispensing.test.ts",
    "services/integration/src/routes/stock-posting.test.ts",
    "services/integration/src/database/dispense-verification-repository.test.ts",
    "services/integration/src/database/clinical-record-audit-repository.test.ts",
    "apps/doctor-web/src/AppPrescriptionPanel.test.tsx",
]
contract_paths = ["docs/05-INTEGRATION-CONTRACT.md", "docs/09-RBAC-PERMISSIONS.md", "docs/10-AUDIT-SPEC.md"]
output["artifacts"] = [
    *(ref(path, "code") for path in code_paths),
    *(ref(path, "test") for path in test_paths),
    *(ref(path, "contract") for path in contract_paths),
]
output["risk_and_fallback"] = (
    "无扫码签名凭据、歧义、缺映射、FEFO 失败或必需审计失败均停止核验；提交结果不明按原键只读核对。"
    "真实包装码源及物理数据库故障注入未验证，不能解除生产门禁。"
)
output["handoff"]["acceptance_conditions"] = [
    "其他 AI 对冻结 Candidate/Parent/changed_paths、JSON Schema、自哈希及全部 repo:// 原始字节引用独立复算",
    "沿 DV-00 至 DV-07 验证扫码错配、伪造凭据、FEFO、权限、审计事务、结果不明与前端反压",
    "区分软件模拟通过与真实 PostgreSQL、ERPNext、Medplum/FHIR、OIDC、浏览器/扫码设备 UNVERIFIED",
]
output["handoff"]["blocked_by"] = ["Independent review pending", "GO_LIVE_WITHHELD", "GL-OBS-5DAY"]
output["segregation_attestation"]["implementation_principal_ref"] = {
    **ref(".agents/work-items/evidence/ACI-0292-VR-029201/repair-plan.md", "decision"),
    "note": "Repair implementer codex@host; original implementer antigravity@host",
}
output["segregation_attestation"]["validation_principal_ref"] = {
    **ref(".agents/work-items/evidence/ACI-0292-VR-029201/original-work-item.json", "decision"),
    "note": "Independent repair validation reserved for another AI",
}
output["segregation_attestation"]["separation_status"] = "NOT_RUNTIME_VERIFIED"
write(output_path, output)
work["agent_output_ref"] = ref(".agents/work-items/agent-outputs/ACI-0292.json")

report_md = "main"  # The markdown report is intentionally written before this binding step.
assert report_md and (WORK / "validation-reports" / "ACI-0292-VR-029201.md").is_file()
evidence_root = ".agents/work-items/evidence/ACI-0292-VR-029201"
result_files = [
    ("Original frozen-byte preflight", "FAIL", f"{evidence_root}/preflight.log"),
    ("Repair integration/domain/stock/audit simulation tests", "PASS", f"{evidence_root}/integration-tests.log"),
    ("Repair Doctor Web component tests", "PASS", f"{evidence_root}/frontend-tests.log"),
    ("Repair full workspace typecheck", "PASS", f"{evidence_root}/typecheck.log"),
    ("Repair targeted ESLint", "PASS", f"{evidence_root}/eslint.log"),
]
governance_log = ROOT / evidence_root / "governance.log"
if governance_log.exists() and "EXIT_CODE=0" in governance_log.read_text(encoding="utf-8"):
    result_files.append(("Repair governance four checks", "PASS", f"{evidence_root}/governance.log"))
report = {
    "schema_version": "2.1.0",
    "report_id": "VR-029201",
    "work_item_id": "ACI-0292",
    "risk_level": "HIGH",
    "scope": {"scope_type": "PROJECT", "tenant_id": "GLOBAL", "clinic_id": "GLOBAL"},
    "implementation_principal": "antigravity@host",
    "validation_principal": "codex@host",
    "approval_principal": "project_owner@ai-clinic-os",
    "validation_mode": "MIXED",
    "commit_or_tree_ref": "Original Candidate/Parent absent; shared HEAD 0dd782097a38d1666792467d74adea9c8f6a63fb; repair parent 214d88682ba65e55f14a3fcc82a9e67ca8bfea6d; final SHA bound externally after commit",
    "commands": [entry[0] for entry in result_files] + ["Physical PostgreSQL, real ERPNext/FHIR/OIDC, browser/device E2E and production"],
    "results": [
        {"command": name, "status": status, "evidence_ref": ref(path)}
        for name, status, path in result_files
    ] + [{"command": "Physical PostgreSQL, real ERPNext/FHIR/OIDC, browser/device E2E and production",
          "status": "NOT_RUN", "evidence_ref": ref(".agents/work-items/validation-reports/ACI-0292-VR-029201.md")}],
    "coverage": [
        "DV-00 FAIL F00 original provenance/schema/self-hash; repair candidate requires other-AI exact-SHA review",
        "DV-01 simulated permission and second-check PASS; real identity UNVERIFIED",
        "DV-02 original FAIL F01; repair exact barcode/proof simulation PASS; real GTIN mapping UNVERIFIED",
        "DV-03 FEFO simulation PASS; real ERPNext UNVERIFIED",
        "DV-04 original FAIL F02/F04; repair audit transaction/read/outcome-unknown simulation PASS; physical PostgreSQL UNVERIFIED",
        "DV-05 original FAIL F03; repair component simulation PASS; browser and reload recovery UNVERIFIED",
        "DV-06 stock-posting gate simulation PASS; real ERP/FHIR UNVERIFIED",
        "DV-07 production gates remain WITHHELD; repairer self-test is not independent acceptance",
    ],
    "unverified_items": [
        "Original delivery has no exact Candidate/Parent/changed_paths",
        "Repair candidate requires clean detached independent validation",
        "Physical PostgreSQL atomicity, lost COMMIT acknowledgement and restart recovery",
        "Real ERPNext item barcode/GTIN, FEFO, expiry, quarantine, UOM and stock movement",
        "Real Medplum/FHIR, external OIDC qualifications, browser and scanner E2E",
        "Persistent cross-restart pending-operation lock and production traffic",
    ],
    "conclusion": "FAIL",
    "evidence": [
        ref(".agents/work-items/validation-reports/ACI-0292-VR-029201.md"),
        ref(f"{evidence_root}/repair-plan.md"),
        ref(f"{evidence_root}/preflight.log"),
        ref(f"{evidence_root}/original-work-item.json"),
        ref(f"{evidence_root}/original-agent-output.json"),
        ref(f"{evidence_root}/original-task-request.json"),
    ],
}
write(report_path, report)
work["validation_report_ref"] = ref(".agents/work-items/validation-reports/ACI-0292-VR-029201.json")
write(work_path, work)

for path, schema_name in (
    (request_path, "task-request.schema.json"),
    (work_path, "work-item.schema.json"),
    (output_path, "agent-output.schema.json"),
    (report_path, "validation-report.schema.json"),
):
    data = load(path)
    schema = load(ROOT / ".agents" / "schemas" / schema_name)
    errors = list(jsonschema.Draft202012Validator(schema).iter_errors(data))
    assert not errors, f"{path.name}: {[error.message for error in errors]}"
    assert data["integrity_sha256"] == self_hash(data), f"{path.name}: self hash mismatch"
    print(f"{path.relative_to(ROOT)} schema=PASS self_hash=PASS raw_sha256={raw_hash(path)}")
for path in (request_path, output_path, report_path):
    data = load(path)
    for item in data.get("evidence", []) + data.get("artifacts", []) + data.get("inputs", []):
        if item["uri"].startswith("repo://"):
            target = ROOT / item["uri"][7:]
            assert target.is_file() and raw_hash(target) == item["integrity_sha256"], item["uri"]
print("active evidence/artifact/input raw-byte refs=PASS")
for key in ("task_request_ref", "agent_output_ref", "validation_report_ref", "human_gate_record"):
    item = work.get(key)
    if item and item["uri"].startswith("repo://"):
        target = ROOT / item["uri"][7:]
        assert target.is_file() and raw_hash(target) == item["integrity_sha256"], key
print("work-item direct refs=PASS")
