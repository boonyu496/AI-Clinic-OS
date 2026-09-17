#!/usr/bin/env python3
"""Point operators at the first-party TCM safety pack.

GitHub/NMPA dumps must not overwrite clinic.p0.tcm-core. The TypeScript
factory in Integration is the source of truth until a clinic doctor signs it.
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PACK = ROOT / "services" / "integration" / "resources" / "safety" / "clinic-p0-tcm-core-v1.json"


def main() -> int:
    if not PACK.exists():
        print(f"missing first-party pack: {PACK}")
        return 1
    payload = json.loads(PACK.read_text(encoding="utf-8"))
    print("rulePackId", payload["rulePackId"])
    print("rulePackVersion", payload["rulePackVersion"])
    print("license", payload["license"])
    print("contentHash", payload["contentHash"])
    print("productionPinned", False)
    print("eighteenIncompatibleRules", len(payload["eighteenIncompatibleRules"]))
    print("nineteenFearRules", len(payload["nineteenFearRules"]))
    print("source", PACK)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
