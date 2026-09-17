# Knowledge ingestion tools

Phase 1 scaffold for clinic knowledge **reference** data. This directory is not
the Knowledge Engine runtime, not a patient record, and not an L4 recommender.

Owner decisions recorded 2026-09-16:

1. GitHub open-source imports are allowed as **DRAFT** knowledge, pending
   clinic-doctor review.
2. NMPA public query pages may be collected with Python, **public fields
   only**, no login/captcha/rate-limit bypass.
3. Safety rules ship before bulk knowledge fill.
4. L4 medication candidates wait for a separate ADR after this infrastructure.

## What this does not do

- Does not write Medplum Patient/Encounter/Condition/MedicationRequest.
- Does not replace ERPNext item/stock facts.
- Does not copy copyrighted label prose into git.
- Does not activate imported rows. `review_status` starts as `DRAFT`.
- Does not load `clinic.p0.tcm-core` into production. The signed pack remains
  `clinic.p0.core` v1.
- Does not implement L4/L5.

## Layout

```text
tools/knowledge-ingestion/
├── README.md
├── sources.json                 # allowed upstreams + license notes
├── fixtures/                    # tiny synthetic samples for dry-run tests
├── schemas/
├── scripts/
│   ├── scrape_nmpa.py           # public NMPA query collector (dry-run default)
│   ├── import_github.py         # clone/record GitHub sources (no clone default)
│   └── build_safety_rules.py    # pointer to the first-party TCM pack
└── data/                        # git-ignored raw downloads
```

## Commands

```bash
python tools/knowledge-ingestion/scripts/scrape_nmpa.py
python tools/knowledge-ingestion/scripts/import_github.py --list
python tools/knowledge-ingestion/scripts/build_safety_rules.py
python tools/knowledge-ingestion/scripts/test_ingestion_scaffold.py
```

Live NMPA fetches require `--live` and `--accept-public-query`. The default is
offline/dry-run against `fixtures/nmpa-public-sample.json`. Delay defaults to
2 seconds. HTTP 403/412/429 stops the run.

GitHub clone requires `--clone` and writes into `data/raw/github/` which is
git-ignored. Import into Postgres is Phase 2.

## Safety rule source of truth

Do not regenerate clinical rules from GitHub or NMPA dumps. The first-party
TCM pack is:

- `services/integration/src/adapters/safety/clinic-p0-tcm-core-rule-pack.ts`
- `services/integration/resources/safety/clinic-p0-tcm-core-v1.json`

That pack is **unsigned**. Clinic-doctor sign-off is still required before any
production pin, same as D-04 / ADR-028.
