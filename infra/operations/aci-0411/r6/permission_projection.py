"""R6-R2: permission applicability from one already-made archive.

Rows come from project_archive's optional collector, so this adds no second
parser and no new dump. Every gating field is validated strictly: a missing
column, a boolean that is NULL or not in {'0','1'}, an unknown script type, or
a NULL/blank doctype reference fails closed instead of silently reporting
"zero applicable". The doctype scope is the original permission contract's
exact target set, bound by its raw hash, never derived from the snapshot
tables. Returns counts, commitments and contract-scoped verdicts only: no role
names, share subjects or script bodies, and absence is asserted only within the
contract doctypes, never globally.
"""
import hashlib
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from r6.archive_projection import project_archive
from r6.job_contract import canonical

EVIDENCE_TABLES = ('tabDocPerm', 'tabCustom DocPerm', 'tabDocShare', 'tabServer Script')
# Original permission contract (raw SHA-256 below), exact target_doctypes.
CONTRACT_RAW_SHA256 = '3dd3c58d17c3dbd50d4ac713ef6285bae6a6221b2da24c9667c0515d0d06d52b'
CONTRACT_DOCTYPES = ('Item', 'Stock Ledger Entry', 'Bin', 'Stock Reservation Entry', 'Sales Order',
                     'Purchase Order', 'Material Request', 'Company', 'Warehouse', 'Server Script')
SCRIPT_TYPE = 'Permission Query'
# ACI-0400 hash-pinned native Server Script.script_type options; unknowns fail closed.
KNOWN_SCRIPT_TYPES = frozenset({'DocType Event', 'Scheduler Event', 'Permission Query', 'API', 'Workflow Task'})

REQUIRED_COLUMNS = {
    'tabDocPerm': ('parent', 'role', 'permlevel', 'read', 'if_owner'),
    'tabCustom DocPerm': ('parent', 'role', 'permlevel', 'read', 'if_owner'),
    'tabDocShare': ('share_doctype', 'user', 'read'),
    'tabServer Script': ('name', 'script_type', 'reference_doctype', 'disabled'),
}

def _flag(value):
    """A MariaDB tinyint dumped as text is '0' or '1'. NULL or anything else is
    an anomaly we refuse to interpret, so the verdict fails closed."""
    if value not in ('0', '1'):
        raise ValueError('ILLEGAL_OR_NULL_BOOLEAN_FIELD')
    return value == '1'

def _doctype(value):
    """A doctype reference used for applicability must be non-blank text."""
    if not isinstance(value, str) or not value or value != value.strip():
        raise ValueError('NULL_OR_BLANK_DOCTYPE_REFERENCE')
    return value

def _contract_binding(contract):
    targets = contract.get('target_doctypes') if isinstance(contract, dict) else None
    if (not isinstance(contract, dict) or set(contract) != {'contract_raw_sha256', 'target_doctypes'}
            or contract['contract_raw_sha256'] != CONTRACT_RAW_SHA256
            or not isinstance(targets, list) or not all(isinstance(t, str) for t in targets)
            or len(targets) != len(set(targets))
            or set(targets) != set(CONTRACT_DOCTYPES)):
        raise ValueError('PERMISSION_CONTRACT_BINDING_MISMATCH')
    return {'contract_raw_sha256': CONTRACT_RAW_SHA256, 'target_doctypes': list(CONTRACT_DOCTYPES)}

def project_permission_evidence(path, expected_hash, scope, original_items, contract):
    binding = _contract_binding(contract)
    base = project_archive(path, expected_hash, scope, original_items, collect_tables=EVIDENCE_TABLES)
    collected = base.pop('collected_rows')
    for table, required in REQUIRED_COLUMNS.items():
        if table not in base['table_inventory']:
            raise ValueError('EVIDENCE_TABLE_NOT_IN_SNAPSHOT')
        if not set(required) <= set(collected[table]['columns']):
            raise ValueError('EVIDENCE_TABLE_MISSING_REQUIRED_COLUMN')

    evidence = {}
    for table, fields in (
            ('tabDocPerm', ('parent', 'role', 'permlevel', 'read', 'if_owner')),
            ('tabCustom DocPerm', ('parent', 'role', 'permlevel', 'read', 'if_owner')),
            ('tabDocShare', ('share_doctype', 'user', 'read')),
            ('tabServer Script', ('script_type', 'reference_doctype', 'disabled'))):
        evidence[table] = _commitment(collected[table]['rows'], fields)

    enabled_permission_queries = []
    for row in collected['tabServer Script']['rows']:
        if row['script_type'] not in KNOWN_SCRIPT_TYPES:
            raise ValueError('UNKNOWN_SERVER_SCRIPT_TYPE')
        if not _flag(row['disabled']) and row['script_type'] == SCRIPT_TYPE:  # disabled=='0' means enabled
            enabled_permission_queries.append(_doctype(row['reference_doctype']))
    applicable_scripts = [d for d in enabled_permission_queries if d in CONTRACT_DOCTYPES]
    shares = [d for d in (_doctype(r['share_doctype']) for r in collected['tabDocShare']['rows'])
              if d in CONTRACT_DOCTYPES]
    return {**base, 'permission_evidence': {
        'tables': evidence,
        'contract_binding': binding,
        'contract_doctypes_checked': list(CONTRACT_DOCTYPES),
        'permission_query_scripts_enabled_total': len(enabled_permission_queries),
        'permission_query_scripts_for_contract_doctypes': len(applicable_scripts),
        'docshares_total': len(collected['tabDocShare']['rows']),
        'docshares_for_contract_doctypes': len(shares),
        'user_permissions_for_scope_user': len(base['selected_configuration']['user_permissions']),
        'absence_scope': 'CONTRACT_DOCTYPES_ONLY_NOT_GLOBAL'}}

def _commitment(rows, fields):
    digest = hashlib.sha256()
    for row in rows:
        digest.update(canonical([row.get(f) for f in fields]) + b'\n')
    return {'rows': len(rows), 'fields': list(fields), 'sha256': digest.hexdigest()}
