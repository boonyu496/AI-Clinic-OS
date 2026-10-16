"""R6-R2: permission applicability from one already-made archive.

Rows come from project_archive's optional collector, so this adds no second
parser and no new dump. Returns counts and verdicts only: no role names, no
share subjects, no script bodies.
"""
import hashlib
from archive_projection import project_archive
from job_contract import canonical

EVIDENCE_TABLES = ('tabDocPerm', 'tabCustom DocPerm', 'tabDocShare', 'tabServer Script')
CONTRACT_DOCTYPES = ('Item', 'Stock Ledger Entry', 'Sales Order', 'Purchase Order', 'Material Request')
SCRIPT_TYPE = 'Permission Query'

def project_permission_evidence(path, expected_hash, scope, original_items):
    base = project_archive(path, expected_hash, scope, original_items, collect_tables=EVIDENCE_TABLES)
    rows = base.pop('collected_rows')
    missing = [t for t in EVIDENCE_TABLES if t not in base['table_inventory']]
    if missing:
        raise ValueError('EVIDENCE_TABLE_NOT_IN_SNAPSHOT')
    evidence = {}
    for table, fields in (
            ('tabDocPerm', ('parent', 'role', 'permlevel', 'read', 'if_owner')),
            ('tabCustom DocPerm', ('parent', 'role', 'permlevel', 'read', 'if_owner')),
            ('tabDocShare', ('share_doctype', 'user', 'read')),
            ('tabServer Script', ('script_type', 'reference_doctype', 'disabled'))):
        evidence[table] = _commitment(rows[table], fields)
    enabled_scripts = [r for r in rows['tabServer Script'] if r.get('script_type') == SCRIPT_TYPE and r.get('disabled') == '0']
    applicable_scripts = [r for r in enabled_scripts if r.get('reference_doctype') in CONTRACT_DOCTYPES]
    shares = [r for r in rows['tabDocShare'] if r.get('share_doctype') in CONTRACT_DOCTYPES]
    return {**base, 'permission_evidence': {
        'tables': evidence,
        'contract_doctypes_checked': list(CONTRACT_DOCTYPES),
        'permission_query_scripts_enabled_total': len(enabled_scripts),
        'permission_query_scripts_for_contract_doctypes': len(applicable_scripts),
        'docshares_total': len(rows['tabDocShare']),
        'docshares_for_contract_doctypes': len(shares),
        'user_permissions_for_scope_user': len(base['selected_configuration']['user_permissions']),
        'absence_scope': 'CONTRACT_DOCTYPES_ONLY_NOT_GLOBAL'}}

def _commitment(rows, fields):
    digest = hashlib.sha256()
    for row in rows:
        digest.update(canonical([row.get(f) for f in fields]) + b'\n')
    return {'rows': len(rows), 'fields': list(fields), 'sha256': digest.hexdigest()}
