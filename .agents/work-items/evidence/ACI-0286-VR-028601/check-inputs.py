import hashlib
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[4]
OUT = Path(__file__).resolve().parent
PATHS = [
    ".agents/work-items/ACI-0286.json",
    ".agents/work-items/task-requests/ACI-0286.json",
    ".agents/work-items/agent-outputs/ACI-0286.json",
]


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


results = []
for rel in PATHS:
    path = ROOT / rel
    item = json.loads(path.read_text(encoding="utf-8"))
    declared = item.pop("integrity_sha256", None)
    actual = digest(
        json.dumps(item, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    )
    results.append(
        {
            "path": rel,
            "declared_self_hash": declared,
            "computed_self_hash": actual,
            "self_hash_match": declared == actual,
            "raw_sha256": digest(path.read_bytes()),
        }
    )

work = json.loads((ROOT / PATHS[0]).read_text(encoding="utf-8"))
output = json.loads((ROOT / PATHS[2]).read_text(encoding="utf-8"))
refs = [work["task_request_ref"], work["agent_output_ref"], work["human_gate_record"]]
refs.extend(output["evidence"])
refs.extend(output["artifacts"])
for ref in refs:
    rel = ref["uri"].removeprefix("repo://")
    path = ROOT / rel
    actual = digest(path.read_bytes()) if path.is_file() else None
    results.append(
        {
            "uri": ref["uri"],
            "exists": path.is_file(),
            "declared_raw_sha256": ref["integrity_sha256"],
            "computed_raw_sha256": actual,
            "raw_hash_match": actual == ref["integrity_sha256"],
        }
    )

(OUT / "input-integrity.json").write_text(
    json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)
print(json.dumps(results, ensure_ascii=False))
