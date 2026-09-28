import hashlib
import json
from pathlib import Path

from jsonschema import Draft202012Validator


ROOT = Path(__file__).resolve().parents[4]
EVIDENCE = Path(__file__).resolve().parent
BASE = ".agents/work-items/evidence/ACI-0286-VR-028601/"
REPORT = ".agents/work-items/validation-reports/ACI-0286-VR-028601"


def ref(path: str) -> dict[str, str]:
    return {
        "uri": "repo://" + path,
        "integrity_sha256": hashlib.sha256((ROOT / path).read_bytes()).hexdigest(),
    }


checks = [
    ("git rev-parse HEAD and git ls-tree on clean review worktree", "FAIL", "git-identity.txt"),
    ("reviewer raw-byte and self-hash check for submitted inputs", "PASS", "input-integrity.json"),
    ("node isolated verify-clin-dx-e2e.mjs --self-test", "PASS", "isolated-model-self-test.log"),
    ("corepack pnpm --filter @ai-clinic/integration exec vitest run three clinical route tests", "PASS", "baseline-route-tests.log"),
    ("corepack pnpm typecheck", "PASS", "baseline-typecheck.log"),
    ("corepack pnpm --filter @ai-clinic/integration exec vitest run temporary independent note audit probe", "FAIL", "independent-probe.log"),
    ("Candidate/Parent/changed_paths exact detached checkout", "NOT_RUN", "git-identity.txt"),
    ("real PostgreSQL, external Medplum/Dex and browser E2E", "NOT_RUN", "baseline-route-tests.log"),
]
coverage = [
    "CC-00 FAIL R1-F01: candidate SHA, parent SHA and changed_paths absent; Git tree excludes submitted artifacts",
    "CC-01 UNVERIFIED: baseline explicit note confirmation tests pass; no exact candidate",
    "CC-02 UNVERIFIED: baseline amendment tests pass; no exact candidate or physical PostgreSQL",
    "CC-03 UNVERIFIED: baseline Condition route tests pass; no exact candidate or external Medplum",
    "CC-04 UNVERIFIED: baseline medication abstention route tests pass; no exact candidate",
    "CC-05 UNVERIFIED: baseline scope tests pass; no exact candidate or external identity provider",
    "CC-06 FAIL R1-F03: terminal audit failure returns 503 after note confirmation and FHIR sync are called",
    "CC-07 FAIL R1-F01/R1-F02: 38 simulation cases are disconnected from production; candidate-level gates not run",
]
record = {
    "schema_version": "2.1.0",
    "report_id": "VR-028601",
    "work_item_id": "ACI-0286",
    "risk_level": "HIGH",
    "scope": {"scope_type": "PROJECT", "tenant_id": "GLOBAL", "clinic_id": "GLOBAL"},
    "implementation_principal": "antigravity@host",
    "validation_principal": "codex@host",
    "approval_principal": "project_owner@ai-clinic-os",
    "validation_mode": "MIXED",
    "commit_or_tree_ref": "BYTE_FROZEN_PREFLIGHT_NOT_EXACT_SHA; clean_review_HEAD=0dd782097a38d1666792467d74adea9c8f6a63fb; ACI-0286 Candidate/Parent/changed_paths NOT_SUPPLIED",
    "commands": [command for command, _, _ in checks],
    "results": [
        {"command": command, "status": status, "evidence_ref": ref(BASE + file)}
        for command, status, file in checks
    ],
    "coverage": coverage,
    "unverified_items": [
        "Exact ACI-0286 Git candidate and candidate-level CI/governance NOT_RUN",
        "Real PostgreSQL and transaction recovery NOT_RUN",
        "External Medplum and Dex NOT_RUN",
        "Browser E2E and production NOT_RUN",
        "GO_LIVE_WITHHELD and GL-OBS-5DAY remain effective",
    ],
    "conclusion": "FAIL",
    "evidence": [
        ref(REPORT + ".md"),
        *[
            ref(BASE + file)
            for file in [
                "submitted-inputs.zip",
                "submitted-inputs-manifest.json",
                "input-integrity.json",
                "reviewed-production-hashes.json",
                "model-wiring-search.txt",
                "independent-probe.test.ts",
                "independent-probe.log",
                "baseline-route-tests.log",
                "baseline-typecheck.log",
            ]
        ],
    ],
}
record["integrity_sha256"] = hashlib.sha256(
    json.dumps(record, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
).hexdigest()
schema = json.loads((ROOT / ".agents/schemas/validation-report.schema.json").read_text(encoding="utf-8"))
errors = list(Draft202012Validator(schema).iter_errors(record))
if errors:
    raise SystemExit("; ".join(str(error) for error in errors))
target = ROOT / (REPORT + ".json")
target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"report": str(target), "schema_errors": 0, "self_hash": record["integrity_sha256"]}))
