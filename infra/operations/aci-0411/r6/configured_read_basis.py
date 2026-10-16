"""Count archive configuration candidates; never decide native access rights.

Both DocPerm sets stay separate: selecting native metadata, resolving profiles,
controller permissions, ownership, user permissions, hooks and cache are outside
this observation. No raw subjects, role names or permission rows leave it.
"""
import hashlib
import re
from archive_projection import project_archive
from job_contract import canonical
from permission_projection import _contract_binding

TABLE_COLUMNS = {
    'tabDocPerm': {'parent', 'role', 'permlevel', 'read', 'if_owner'},
    'tabCustom DocPerm': {'parent', 'role', 'permlevel', 'read', 'if_owner'},
    'tabHas Role': {'parenttype', 'parent', 'role'},
    'tabUser': {'name', 'enabled', 'user_type', 'modified', 'role_profile_name'},
}
AUTOMATIC_ROLES = frozenset({'All', 'Guest', 'Desk User', 'Administrator'})
NATIVE_BASIS = {
    'frappe/permissions.py': '473ff424611e2056df3cf88bf0adbd023b5cf820857d97538c0f717cd6597ae0',
    'frappe/model/meta.py': '08d79824ae6a6fef9ce9e67c5abbbc2e5bd37b85bf11b06c6b1b4f2cf0a72445',
}

def _text(value):
    if not isinstance(value, str) or not value or value != value.strip():
        raise ValueError('READ_BASIS_INVALID_TEXT')
    return value

def _flag(value):
    if value not in ('0', '1'):
        raise ValueError('READ_BASIS_INVALID_FLAG')
    return value == '1'

def project_configured_read_basis(path, archive_hash, scope, original_items, contract, scope_hash):
    binding = _contract_binding(contract)
    if (not isinstance(scope, dict) or set(scope) != {'tenant', 'clinic', 'user'}
            or any(not isinstance(v, str) or not v or v != v.strip() for v in scope.values())
            or scope['user'] in ('Administrator', 'Guest')
            or not isinstance(scope_hash, str) or not re.fullmatch('[a-f0-9]{64}', scope_hash)
            or hashlib.sha256(canonical(scope)).hexdigest() != scope_hash):
        raise ValueError('READ_BASIS_ORIGINAL_SCOPE_REQUIRED')
    base = project_archive(path, archive_hash, scope, original_items, collect_tables=tuple(TABLE_COLUMNS))
    collected = base['collected_rows']
    for table, fields in TABLE_COLUMNS.items():
        if (table not in base['table_inventory'] or not fields <= set(collected[table]['columns'])):
            raise ValueError('READ_BASIS_SCHEMA_INCOMPLETE')
    user = base['selected_configuration']['user'][0]
    if (user['name'] != scope['user'] or user['enabled'] != '1'
            or user['user_type'] not in ('System User', 'Website User') or not user['modified']):
        raise ValueError('READ_BASIS_USER_UNSUPPORTED')
    explicit = []
    for row in collected['tabHas Role']['rows']:
        for field in ('parenttype', 'parent', 'role'):
            _text(row[field])
        if row['parenttype'] == 'User' and row['parent'] == scope['user']:
            explicit.append(row['role'])
    if len(explicit) != len(set(explicit)):
        raise ValueError('READ_BASIS_DUPLICATE_ROLE')
    roles = (set(explicit) - AUTOMATIC_ROLES) | {'All', 'Guest'}
    if user['user_type'] == 'System User':
        roles.add('Desk User')
    targets = binding['target_doctypes']
    tables = {}
    for table in ('tabDocPerm', 'tabCustom DocPerm'):
        counts = {d: {'rows': 0, 'subject_role_level0_rows': 0,
                      'read_rows_without_if_owner': 0, 'read_rows_with_if_owner': 0} for d in targets}
        for row in collected[table]['rows']:
            parent, role = _text(row['parent']), _text(row['role'])
            if not isinstance(row['permlevel'], str) or not re.fullmatch(r'0|[1-9][0-9]*', row['permlevel']):
                raise ValueError('READ_BASIS_INVALID_PERMLEVEL')
            read, owner = _flag(row['read']), _flag(row['if_owner'])
            if parent not in counts:
                continue
            count = counts[parent]
            count['rows'] += 1
            if role in roles and row['permlevel'] == '0':
                count['subject_role_level0_rows'] += 1
                if read:
                    count['read_rows_with_if_owner' if owner else 'read_rows_without_if_owner'] += 1
        tables[table] = {'archive_commitment': base['table_inventory'][table], 'by_doctype': counts}
    return {'kind': 'ARCHIVE_CONFIGURED_READ_RULE_CANDIDATES_ONLY', 'archive_sha256': archive_hash,
            'contract_binding': binding, 'subject_scope_sha256': scope_hash,
            'native_source_basis_sha256': dict(NATIVE_BASIS),
            'derived_role_count': len(roles), 'derived_role_set_sha256': hashlib.sha256(canonical(sorted(roles))).hexdigest(),
            'role_profile_name_present': bool(user['role_profile_name']),
            'tables': tables, 'proof_boundary': base['proof_boundary'],
            'authorization_decision': 'NOT_PERFORMED', 'native_meta_selection_evaluated': False,
            'effective_role_set_proven': False, 'profile_information_complete': False,
            'ownership_evaluated': False, 'user_permission_expansion_evaluated': False,
            'controller_hooks_cache_evaluated': False, 'live_database_freshness_proven': False,
            'all400requirements_proven': False, 'whole411_closed': False,
            'history_read_authorized': False, 'business_rows_exported': 0}
