# Knowledge ingestion tools

Phase 1 scaffold plus Phase 2 WP-2.1 fixture staging for clinic knowledge
**reference** data. This directory is not the Knowledge Engine runtime, not a
patient record, and not an L4 recommender. WP-2.1 does not load 794 official
NEDL rows, live NMPA product pages, or GitHub clone bodies.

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
│   ├── import_western_reference.py  # WP-2.1 NEDL/NMPA/yuanyanyao identity merge
│   └── build_safety_rules.py    # pointer to the first-party TCM pack
└── data/                        # git-ignored raw downloads
```

## Commands

```bash
python tools/knowledge-ingestion/scripts/scrape_nmpa.py
python tools/knowledge-ingestion/scripts/import_western_reference.py
python tools/knowledge-ingestion/scripts/import_github.py --list
python tools/knowledge-ingestion/scripts/build_safety_rules.py
python tools/knowledge-ingestion/scripts/test_ingestion_scaffold.py
```

Live NMPA fetches require `--live` and `--accept-public-query`. The default is
offline/dry-run against `fixtures/nmpa-public-sample.json`. Delay defaults to
2 seconds. HTTP 403/412/429 stops the run.

GitHub clone requires `--clone` and writes into `data/raw/github/` which is
git-ignored. WP-2.1 `import_western_reference.py` merges synthetic NEDL/NMPA/
yuanyanyao identity fixtures into a DRAFT/STAGED payload. Live NEDL PDF, live
NMPA product extract, and yuanyanyao clone flags fail closed. Domain staging
lives in Integration and still requires tenant/clinic scope; rows stay DRAFT.
WP-2.2 TCM import and WP-2.3 doctor review UI are not in this slice.

## Safety rule source of truth

Do not regenerate clinical rules from GitHub or NMPA dumps. The first-party
TCM pack is:

- `services/integration/src/adapters/safety/clinic-p0-tcm-core-rule-pack.ts`
- `services/integration/resources/safety/clinic-p0-tcm-core-v1.json`

That pack is **unsigned**. Clinic-doctor sign-off is still required before any
production pin, same as D-04 / ADR-028.
