-- ACI-0132 data impact: new empty operational tables for device-agnostic
-- clinic device mapping, print retry attempts, and barcode scan attempts.
-- Not a second patient record, ledger, prescription store, or inventory fact.
-- Does not store vendor SDK payloads, drug names, amounts, or PHI.
CREATE TABLE ops_clinic_device_map (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  device_role VARCHAR(32) NOT NULL
    CHECK (
      device_role IN (
        'PRESCRIPTION_PRINTER',
        'RECEIPT_PRINTER',
        'LABEL_PRINTER',
        'BARCODE_SCANNER'
      )
    ),
  channel VARCHAR(32) NOT NULL
    CHECK (
      channel IN (
        'BROWSER_OS_PRINT',
        'HID_KEYBOARD_WEDGE'
      )
    ),
  display_label VARCHAR(120),
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, clinic_id, device_role)
);

CREATE TABLE ops_print_attempt (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  job_id UUID NOT NULL,
  attempt_no INTEGER NOT NULL CHECK (attempt_no >= 1),
  document_kind VARCHAR(32) NOT NULL
    CHECK (
      document_kind IN (
        'FORMAL_PRESCRIPTION',
        'DISPENSE_LABEL',
        'RECEIPT'
      )
    ),
  device_role VARCHAR(32) NOT NULL
    CHECK (
      device_role IN (
        'PRESCRIPTION_PRINTER',
        'RECEIPT_PRINTER',
        'LABEL_PRINTER'
      )
    ),
  channel VARCHAR(32) NOT NULL
    CHECK (channel = 'BROWSER_OS_PRINT'),
  source_kind VARCHAR(32) NOT NULL
    CHECK (
      source_kind IN (
        'PRESCRIPTION',
        'DISPENSE',
        'CHARGE',
        'PRINT'
      )
    ),
  source_id VARCHAR(64) NOT NULL,
  encounter_id VARCHAR(64),
  outcome VARCHAR(16) NOT NULL
    CHECK (outcome IN ('ATTEMPTED', 'SUCCEEDED', 'FAILED')),
  failure_code VARCHAR(64),
  recorded_at TIMESTAMPTZ NOT NULL,
  UNIQUE (tenant_id, clinic_id, job_id, attempt_no)
);

CREATE INDEX ops_print_attempt_clinic_job_idx
  ON ops_print_attempt (tenant_id, clinic_id, job_id, attempt_no DESC);

CREATE TABLE ops_barcode_scan_attempt (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  purpose VARCHAR(32) NOT NULL
    CHECK (purpose IN ('DRUG_LOOKUP', 'BATCH_LOOKUP')),
  outcome VARCHAR(16) NOT NULL
    CHECK (outcome IN ('MATCHED', 'UNRECOGNIZED', 'AMBIGUOUS')),
  payload_length INTEGER NOT NULL CHECK (payload_length >= 0),
  candidate_count INTEGER NOT NULL CHECK (candidate_count >= 0),
  recorded_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX ops_barcode_scan_attempt_clinic_idx
  ON ops_barcode_scan_attempt (tenant_id, clinic_id, recorded_at DESC);
