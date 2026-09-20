"""Register the pinned Marley healthcare app in a production Frappe bench."""

from __future__ import annotations

import json
from pathlib import Path

APPS_JSON = Path("/home/frappe/frappe-bench/sites/apps.json")
APPS_TXT = Path("/home/frappe/frappe-bench/sites/apps.txt")
COMMIT = "fe0af92825f3ad303dae4c6e241aa876ffd70841"
BRANCH = "v16.5.1"
VERSION = "16.5.1"


def main() -> None:
    data = json.loads(APPS_JSON.read_text())
    data["healthcare"] = {
        "is_repo": False,
        "resolution": {"commit_hash": COMMIT, "branch": BRANCH},
        "required": ["erpnext"],
        "idx": 3,
        "version": VERSION,
    }
    APPS_JSON.write_text(json.dumps(data, indent=4) + "\n")
    names = APPS_TXT.read_text().split()
    if "healthcare" not in names:
        names.append("healthcare")
        APPS_TXT.write_text("\n".join(names) + "\n")
    print("HEALTHCARE_REGISTERED")


if __name__ == "__main__":
    main()
