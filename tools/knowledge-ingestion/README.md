# Knowledge ingestion tools

Phase 1 scaffold plus Phase 2 WP-2.1/WP-2.2 fixture staging for clinic
**reference** data. This directory is not the Knowledge Engine runtime, not a
patient record, and not an L4 recommender. WP-2.1 synthetic path does not load
794 official NEDL rows, live NMPA product pages, or GitHub clone bodies.
ACI-0236 adds a **parallel official identity path** that still stays DRAFT and
does not copy 794-row PDFs or label prose into git. WP-2.2 does not clone
tcm-db / TCM-Ancient-Books / TCMOC, does not live-fetch GB/T 15657, and
does not copy classic-book prose.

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
│   ├── import_western_reference.py  # WP-2.1 synthetic identity merge
│   ├── parse_nedl_identity.py       # ACI-0236 official identity parse (not persist)
│   ├── import_tcm_reference.py      # WP-2.2 identity merge (not the persist path)
│   └── build_safety_rules.py    # pointer to the first-party TCM pack
└── data/                        # git-ignored raw downloads
```

## Commands

```bash
python tools/knowledge-ingestion/scripts/scrape_nmpa.py
python tools/knowledge-ingestion/scripts/import_western_reference.py
python tools/knowledge-ingestion/scripts/parse_nedl_identity.py
python tools/knowledge-ingestion/scripts/import_tcm_reference.py
# persist the merged JSON through Integration (requires DATABASE_URL and
# allowlisted KNOWLEDGE_WP21_* or KNOWLEDGE_WP21_OFFICIAL_* or KNOWLEDGE_WP22_*
# identities; see fixtures/wp21-import-allowlist.json,
# wp21-official-import-allowlist.json and wp22-import-allowlist.json).
# Env matching is not IAM.
# pnpm --filter @ai-clinic/integration exec tsx src/database/stage-western-knowledge.ts \
#   --payload tools/knowledge-ingestion/data/processed/western-reference-draft.json \
#   --correlation-id corr-wp21 --release-id <uuid> --audit-id <uuid>
# Official identity payload generatedBy parse_nedl_identity.py uses the
# KNOWLEDGE_WP21_OFFICIAL_* allowlist and importWesternOfficialIdentity.
# pnpm --filter @ai-clinic/integration exec tsx src/database/stage-tcm-knowledge.ts \
#   --payload tools/knowledge-ingestion/data/processed/tcm-reference-draft.json \
#   --correlation-id corr-wp22 --release-id <uuid> --audit-id <uuid>
python tools/knowledge-ingestion/scripts/import_github.py --list
python tools/knowledge-ingestion/scripts/build_safety_rules.py
python tools/knowledge-ingestion/scripts/test_ingestion_scaffold.py
```

Live NMPA fetches require `--live` and `--accept-public-query`. The default is
offline/dry-run against `fixtures/nmpa-public-sample.json`. Delay defaults to
2 seconds. HTTP 403/412/429 stops the run.

GitHub clone requires `--clone` and writes into `data/raw/github/` which is
git-ignored. WP-2.1 `import_western_reference.py` merges synthetic NEDL/NMPA/
yuanyanyao identity fixtures only through `productLinks` in
`fixtures/wp21-import-allowlist.json`. Name plus dosage form is not a product
identity. Persist accepts only catalog rows from that allowlist, not a
self-filled `generatedBy` label. Persist row IDs are assigned per
tenant/clinic/release. Duplicate NEDL codes, cross-source mapped-product
conflicts, and `TCM_HERB` fail closed. An existing custom `--output` is never
overwritten or deleted, regardless of JSON content. Failure may discard only a
canonical artifact at the default controlled output; success may replace that
same default path and uses a unique temp file. Persist is
`services/integration/src/database/stage-western-knowledge.ts`, which routes by
payload `generatedBy`: synthetic fixtures call `importWesternKnowledgeFixtures`
using `KNOWLEDGE_WP21_*`; official identity calls `importWesternOfficialIdentity`
using `KNOWLEDGE_WP21_OFFICIAL_*`. CLI roles are not authorization. Success
writes release + drugs + audit in one transaction. Live NEDL PDF, live NMPA
product extract, and yuanyanyao clone flags still fail closed on this persist
CLI. Official PDF download belongs to `parse_nedl_identity.py` with
`--live-nedl-pdf --accept-public-policy` and still needs a JSON/CSV identity
extract. Rows stay DRAFT. Official `nedlCode` must not use `SYN-`.
NMPA sidecar merge uses explicit `productLinks` only; persist re-checks the
same mapping and rejects self-filled `generatedBy` plus unmapped approval
numbers. Official payloads keep `sourceUrl`, `versionLabel`, extract hash, and
an unverified provenance marker for clinic-doctor review. Lost commit receipts
return `KNOWLEDGE_WRITE_OUTCOME_UNKNOWN`; confirm the original release/audit
ids and do not retry with new keys.
WP-2.2 `import_tcm_reference.py` merges synthetic herb/formula/classic/
diagnosis/acupoint identity fixtures by explicit codes in
`fixtures/wp22-import-allowlist.json`. Name matching is not identity.
Formula composition must reference a herbCode present in the same payload.
Classic originalText may only be the synthetic marker. Persist is
`services/integration/src/database/stage-tcm-knowledge.ts`. Live clone and
GB/T fetch flags fail closed. WP-2.3 doctor review UI is not in this slice.

## Safety rule source of truth

Do not regenerate clinical rules from GitHub or NMPA dumps. The first-party
TCM pack is:

- `services/integration/src/adapters/safety/clinic-p0-tcm-core-rule-pack.ts`
- `services/integration/resources/safety/clinic-p0-tcm-core-v1.json`

That pack is **unsigned**. Clinic-doctor sign-off is still required before any
production pin, same as D-04 / ADR-028.

## W04 official diagnosis DRAFT preview (ACI-0324)

`parse_diagnosis_catalog.py --input <original.xls> --output <new-external.json>` reads the pinned legacy XLS offline. Source registry is `services/integration/src/domain/diagnosis-source-registry.json`; it is a DRAFT source, not an accepted current catalog or permission to publish. Use the optional `requirements-diagnosis-preview.txt` with `pip install --require-hashes --target <isolated-reader-dir>` and set PYTHONPATH. No runtime dependency is added. Primary, additional-only, composite and retired tuples retain row positions/symbols/uncertainty; the 2021 source is not relabeled as 2022. Existing output is never overwritten. Integration `validateDiagnosisCatalogPreview` checks the pinned extract and always returns `usableForFormalDiagnosis=false`. Full dictionaries stay outside git. See the W04 governance report for current source-use/adoption and FHIR confirmation gates.
