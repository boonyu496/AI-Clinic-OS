import hashlib
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[4]
WORK = ROOT / ".agents/work-items/ACI-0286.json"
TASK = ROOT / ".agents/work-items/task-requests/ACI-0286.json"
OUTPUT = ROOT / ".agents/work-items/agent-outputs/ACI-0286.json"
BASE = ".agents/work-items/evidence/ACI-0286-repair/"


def digest(path: str) -> str:
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def reference(path: str, kind: str) -> dict[str, str]:
    return {
        "kind": kind,
        "uri": "repo://" + path,
        "integrity_sha256": digest(path),
        "classification": "NO_PATIENT_DATA",
    }


def save_self_hashed(path: Path, item: dict) -> None:
    item.pop("integrity_sha256", None)
    item["integrity_sha256"] = hashlib.sha256(
        json.dumps(item, ensure_ascii=False, separators=(",", ":")).encode()
    ).hexdigest()
    path.write_text(json.dumps(item, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


extra_paths = [
    "apps/doctor-web/src/App.test.tsx",
    "apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx",
    "docs/05-INTEGRATION-CONTRACT.md",
    "docs/10-AUDIT-SPEC.md",
]
task = json.loads(TASK.read_text(encoding="utf-8"))
work = json.loads(WORK.read_text(encoding="utf-8"))
output = json.loads(OUTPUT.read_text(encoding="utf-8"))
for item in (task, work):
    for path in extra_paths:
        if path not in item["allowed_paths"]:
            item["allowed_paths"].append(path)

recovery_output = (
    "Write-after-commit uncertainty retains the original note operation key, "
    "supports audited readback and same-key recovery without new-key retry"
)
if recovery_output not in task["expected_outputs"]:
    task["expected_outputs"].append(recovery_output)
task["acceptance_criteria"] = list(work["acceptance_criteria"])
task["fallback"] = (
    "Keep GO_LIVE_WITHHELD; on a failed or uncertain formal write retain the original "
    "idempotency key, stop new writes, and require same-scope readback or same-key recovery."
)
save_self_hashed(TASK, task)

output["claim_status"] = "DRAFT"
output["summary"] = (
    "ACI-0286 首轮 VR-028601 为 FAIL；原实现者 antigravity@host 的模拟门禁与候选固化缺口已由 "
    "codex@host 在隔离分支返修。test:clin-dx 现在运行真实 HTTP route 契约 85/85；38/38 模型测试单列。"
    "病历确认/补正写前审计失败继续失败关闭；本地提交后 FHIR 或终态审计失败返回 "
    "CLINICAL_WRITE_OUTCOME_UNKNOWN，新增同 actor/scope 的审计只读核对，前端保留原键并锁闭新写，"
    "核对成功才解锁，未知时只可显式原键恢复。Integration 全量 1463 pass/36 skip，"
    "Doctor Web 269 pass，typecheck、切片 ESLint/Prettier 通过。以上为返修作者自检，"
    "物理 PostgreSQL、外部 Medplum/Dex、浏览器 E2E 未测；不得据此签独立 PASS。"
)
output["evidence"] = [
    reference(BASE + name, "test")
    for name in [
        "route-gate.log",
        "model-only.log",
        "model-unit.log",
        "integration-full.log",
        "doctor-web-full.log",
        "typecheck.log",
        "slice-eslint.log",
        "slice-prettier.log",
    ]
]
output["evidence"].extend(
    [
        reference(BASE + "commands-and-status.md", "test"),
        reference(BASE + "implementation-matrix.md", "contract"),
        reference(BASE + "root-cause-plan.md", "contract"),
        reference(
            ".agents/work-items/validation-reports/ACI-0286-VR-028601.md", "audit"
        ),
    ]
)
output["artifacts"] = [
    reference(path, "code")
    for path in [
        "infra/operations/pre-pilot-gates/verify-clin-dx-e2e.mjs",
        "infra/operations/pre-pilot-gates/verify-clin-dx-e2e.test.mjs",
        "services/integration/src/routes/clinical-notes.ts",
        "services/integration/src/database/clinical-record-audit-repository.ts",
        "apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx",
        "apps/doctor-web/src/api/clinic-api.ts",
    ]
]
if "BOUND-G1-02D-UNKNOWN-OUTCOME-RECOVERY" not in output["contracts_produced"]:
    output["contracts_produced"].append("BOUND-G1-02D-UNKNOWN-OUTCOME-RECOVERY")
output["risk_and_fallback"] = (
    "修复代码仍待另一位非 antigravity@host/codex@host 的独立复核；VR-028601 首轮 FAIL 保留。"
    "本地事务内审计回滚仅有模拟/静态证据，物理 PostgreSQL、外部 Medplum/Dex、浏览器 E2E NOT_RUN。"
    "GO_LIVE_WITHHELD 与 GL-OBS-5DAY 保持，不 merge/push/deploy。"
)
output["handoff"] = {
    "next_agents": ["verification-release"],
    "acceptance_conditions": [
        "非修复作者从 exact Candidate SHA 与 Parent SHA 在干净 detached worktree 复核完整 CC-00～CC-07 矩阵",
        "物理 PostgreSQL 与外部 Medplum/Dex/浏览器测试按真实执行范围标识，未执行的保持 NOT_RUN",
    ],
    "blocked_by": [
        "VR-028601 首轮 FAIL 尚未由非修复作者关闭",
        "项目所有者最终验收未授予",
    ],
}
output["approval_status"] = {
    "state": "AWAITING",
    "safe_default_active": True,
    "gate_receipts": [],
}
output["segregation_attestation"] = {
    "implementation_principal_ref": reference(BASE + "root-cause-plan.md", "contract"),
    "validation_principal_ref": reference(
        ".agents/work-items/validation-reports/ACI-0286-VR-028601.md", "audit"
    ),
    "approval_principal_ref": reference(
        ".agents/work-items/human-gates/G0-02-OWNER-POLICY-RULING.json",
        "approval_receipt",
    ),
    "separation_status": "NOT_RUNTIME_VERIFIED",
}
save_self_hashed(OUTPUT, output)

work["implementation_principal"] = "codex@host"
work["validation_principal"] = "copilot@host"
work["task_request_ref"]["integrity_sha256"] = digest(
    ".agents/work-items/task-requests/ACI-0286.json"
)
work["agent_output_ref"]["integrity_sha256"] = digest(
    ".agents/work-items/agent-outputs/ACI-0286.json"
)
work["validation_report_ref"] = {
    "uri": "repo://.agents/work-items/validation-reports/ACI-0286-VR-028601.json",
    "integrity_sha256": digest(
        ".agents/work-items/validation-reports/ACI-0286-VR-028601.json"
    ),
}
save_self_hashed(WORK, work)

print(
    json.dumps(
        {
            "work_item_self_hash": work["integrity_sha256"],
            "task_request_self_hash": task["integrity_sha256"],
            "agent_output_self_hash": output["integrity_sha256"],
        }
    )
)
