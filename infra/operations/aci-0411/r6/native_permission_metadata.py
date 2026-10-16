"""Fixed native response capture, not a permission evaluator or HTTP client.

The approved caller supplies the authenticated reader and scope provenance.
Keep the returned private evidence in a governed private receipt; log only
the summary. This preserves serialized permission rows, not hidden columns,
native cache/selection execution, authorization or snapshot consistency.
"""
import hashlib
import math
import re
from permission_projection import _contract_binding
from r6.job_contract import canonical

IDENTITY = '/api/method/frappe.auth.get_logged_user'
METADATA = '/api/method/frappe.desk.form.load.getdoctype'
CONFIGURATION = '/api/method/frappe.core.page.permission_manager.permission_manager.get_permissions'
MAX_RESPONSE_BYTES = 2 * 1024 * 1024
MAX_ROWS = 256
MIN_FIELDS = {'role', 'permlevel', 'read', 'select', 'if_owner', 'report'}


def _digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def _json(value, depth=0):
    if depth > 8:
        raise ValueError('NATIVE_PERMISSION_RESPONSE_DEPTH')
    if value is None or type(value) in (bool, int):
        return value
    if type(value) is float and math.isfinite(value):
        return value
    if isinstance(value, str) and len(value) <= MAX_RESPONSE_BYTES:
        return value
    if isinstance(value, list) and len(value) <= 1024:
        return [_json(x, depth + 1) for x in value]
    if isinstance(value, dict) and len(value) <= 256 and all(isinstance(k, str) and 0 < len(k) <= 160 for k in value):
        return {k: _json(v, depth + 1) for k, v in value.items()}
    raise ValueError('NATIVE_PERMISSION_RESPONSE_SHAPE')


def _rows(value, doctype):
    if not isinstance(value, list) or len(value) > MAX_ROWS:
        raise ValueError('NATIVE_PERMISSION_ROWS_REQUIRED')
    out = _json(value)
    for row in out:
        if (not isinstance(row, dict) or not MIN_FIELDS <= set(row)
                or any(not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]{0,127}', k) for k in row)
                or not isinstance(row['role'], str) or not row['role'].strip()
                or ('parent' in row and row['parent'] != doctype)):
            raise ValueError('NATIVE_PERMISSION_ROW_SCOPE_OR_FIELDS')
        if row['permlevel'] is not None and (type(row['permlevel']) is not int or row['permlevel'] < 0):
            raise ValueError('NATIVE_PERMISSION_PERMLEVEL_SHAPE')
        for key in ('read', 'select', 'if_owner', 'report'):
            flag = row[key]
            if flag is not None and not (type(flag) in (int, bool) and flag in (0, 1)):
                raise ValueError('NATIVE_PERMISSION_FLAG_SHAPE')
    return out


def collect_native_permission_metadata(contract, scope, scope_sha256, reader):
    binding = _contract_binding(contract)
    if (not isinstance(scope, dict) or set(scope) != {'tenant', 'clinic', 'user'}
            or any(not isinstance(v, str) or not v or v != v.strip() for v in scope.values())
            or scope['user'] in ('Administrator', 'Guest')
            or not isinstance(scope_sha256, str) or not re.fullmatch('[a-f0-9]{64}', scope_sha256)
            or _digest(scope) != scope_sha256):
        raise ValueError('NATIVE_PERMISSION_ORIGINAL_SCOPE_REQUIRED')
    # Copy caller-owned bindings before any adapter call. They label this
    # observation; native server authorization remains in the existing reader.
    scope = dict(scope)
    transcript = []

    def get(path, params=None):
        try:
            result = reader.read(path, params, 'ACI0411_NATIVE_PERMISSION_METADATA')
        except Exception:
            raise ValueError('NATIVE_PERMISSION_TRANSPORT_FAILED') from None
        if (not isinstance(result, dict) or type(result.get('status')) is not int
                or result['status'] != 200 or result.get('error')
                or not isinstance(result.get('body'), dict)):
            raise ValueError('NATIVE_PERMISSION_READ_REFUSED')
        try:
            body = _json(result['body'])
            if len(canonical(body)) > MAX_RESPONSE_BYTES:
                raise ValueError('NATIVE_PERMISSION_RESPONSE_TOO_LARGE')
        except (TypeError, OverflowError):
            raise ValueError('NATIVE_PERMISSION_RESPONSE_SHAPE') from None
        transcript.append({'path': path, 'params': dict(params) if params else None,
                           'status': 200, 'response_body_sha256': _digest(body)})
        return body

    def identity():
        if get(IDENTITY).get('message') != 'Administrator':
            raise ValueError('NATIVE_PERMISSION_ADMIN_IDENTITY_REQUIRED')

    identity()
    private_targets, public_targets = {}, {}
    for doctype in binding['target_doctypes']:
        body = get(METADATA, {'doctype': doctype})
        docs = body.get('docs')
        if not isinstance(docs, list):
            raise ValueError('NATIVE_PERMISSION_METADATA_REQUIRED')
        matches = [x for x in docs if isinstance(x, dict) and x.get('name') == doctype and x.get('doctype') == 'DocType']
        if len(matches) != 1 or 'permissions' not in matches[0]:
            raise ValueError('NATIVE_PERMISSION_METADATA_TARGET_REQUIRED')
        metadata_rows = _rows(matches[0]['permissions'], doctype)
        configuration_rows = _rows(get(CONFIGURATION, {'doctype': doctype}).get('message'), doctype)
        private_targets[doctype] = {'native_metadata_rows': metadata_rows,
                                   'native_configuration_rows': configuration_rows}
        public_targets[doctype] = {}
        for source, rows in private_targets[doctype].items():
            # Ordered raw rows preserve duplicates, NULL and every returned key.
            public_targets[doctype][source] = {'rows': len(rows), 'ordered_rows_sha256': _digest(rows),
                                              'returned_fields': sorted({k for row in rows for k in row})}
    identity()
    return {'private_evidence': {'scope': scope, 'contract_binding': binding,
                                'requests': transcript, 'targets': private_targets},
            'summary': {'kind': 'NATIVE_SERIALIZED_PERMISSION_ROWS_ONLY',
                        'subject_scope_sha256': scope_sha256, 'contract_binding': binding,
                        'request_count': len(transcript), 'targets': public_targets,
                        'private_evidence_sha256': _digest({'scope': scope, 'contract_binding': binding,
                                                           'requests': transcript, 'targets': private_targets}),
                        'proof_boundary': {'authorization_decision': 'NOT_PERFORMED',
                                           'original_subject_access_tested': False,
                                           'complete_database_columns_proven': False,
                                           'native_selection_execution_proven': False,
                                           'custom_docperm_replacement_proven': False,
                                           'cache_database_freshness_proven': False,
                                           'same_archive_cutoff_proven': False,
                                           'original409_state_proven': False,
                                           'actual_owner_or_user_permission_expansion_proven': False,
                                           'concurrent_ddl_absence_proven': False,
                                           'schema_stability_proven': False,
                                           'history_read_authorized': False,
                                           'all400requirements_proven': False}}}
