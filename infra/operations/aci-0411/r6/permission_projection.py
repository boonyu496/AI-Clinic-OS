"""R6-R2: permission applicability from one already-made archive.

Rows come from project_archive's optional collector, so this adds no second
parser and no new dump. Every gating field is validated strictly: a missing
column, or a boolean column that is NULL or not in {'0','1'}, fails closed
instead of silently reporting "zero applicable". Returns counts, commitments
and contract-scoped verdicts only: no role names, share subjects or script
bodies, and absence is asserted only within the contract doctypes, never
globally.
"""
import hashlib
from archive_projection import project_archive
from job_contract import TABLES, canonical

EVIDENCE_TABLES = ('tabDocPerm', 'tabCustom DocPerm', 'tabDocShare', 'tabServer Script')
# Permission applicability is a parent-doctype concern; the three line-item
# child tables inherit from their parents and have no independent DocPerm,
# sharing or permission-query script. Deriving from the contract table set keeps
# this list from drifting out of sync with the snapshot contract.
CHILD_TABLES = {'tabSales Order Item', 'tabPurchase Order Item', 'tabMaterial Request Item'}
CONTRACT_DOCTYPES = tuple(sorted(name[3:] for name in TABLES - CHILD_TABLES))
SCRIPT_TYPE = 'Permission Query'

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

def project_permission_evidence(path, expected_hash, scope, original_items):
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

    enabled_scripts = []
    for row in collected['tabServer Script']['rows']:
        if not _flag(row['disabled']):  # disabled=='0' means enabled; NULL/illegal raises
            enabled_scripts.append(row)
    applicable_scripts = [r for r in enabled_scripts
                          if r.get('script_type') == SCRIPT_TYPE and r.get('reference_doctype') in CONTRACT_DOCTYPES]
    shares = [r for r in collected['tabDocShare']['rows'] if r.get('share_doctype') in CONTRACT_DOCTYPES]
    return {**base, 'permission_evidence': {
        'tables': evidence,
        'contract_doctypes_checked': list(CONTRACT_DOCTYPES),
        'permission_query_scripts_enabled_total': len(enabled_scripts),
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
