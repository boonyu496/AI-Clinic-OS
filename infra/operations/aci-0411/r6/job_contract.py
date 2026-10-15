"""R5 native-job protocol. No platform, network or database client."""
import hashlib
import hmac
import json
import math
import os
from pathlib import Path
import re
import stat
import time

PROTOCOL = 'ACI0411_INNODB_TRANSACTION_SNAPSHOT_V1'
PROOF_BOUNDARY = {'global_read_lock': False, 'concurrent_ddl_absence_proven': False,
                  'schema_stability_proven': False, 'global_history_snapshot_proven': False,
                  'consistency_precondition': 'SNAPSHOT_OBJECTS_INNODB_AND_NO_CONCURRENT_DDL',
                  'exact_server_snapshot_timestamp_proven': False,
                  'non_snapshot_tables_consistent': False, 'sequence_values_consistent': False}
TABLES = frozenset({'tabUser', 'tabHas Role', 'tabUser Permission', 'tabDefaultValue', 'tabItem',
    'tabStock Ledger Entry', 'tabStock Reservation Entry', 'tabSales Order', 'tabSales Order Item',
    'tabPurchase Order', 'tabPurchase Order Item', 'tabMaterial Request', 'tabMaterial Request Item'})
# Frappe-native non-transactional tables, never contract evidence; reported outside the snapshot.
NON_SNAPSHOT_TABLES = {'__global_search': 'MyISAM', 'tabData Import Log': 'MyISAM', 'tabError Log': 'MyISAM'}
assert not TABLES & set(NON_SNAPSHOT_TABLES)
FLAGS = ['--skip-lock-all-tables', '--single-transaction', '--skip-lock-tables', '--quick',
         '--skip-add-locks', '--skip-disable-keys', '--no-tablespaces', '--comments', '--dump-date']
FROZEN_R2 = {'worker_snapshot.py': '5a2d96988c0d4c2076b598f1437fed9a44e6f9149999ac6fdc8009b529cbfc46',
             'r2/request_evidence.py': 'd7f02e737a3897a72cea2d3b5d9b2fbbcaa4303da0ebe7ab5a4eb411ac9724b6',
             'r2/snapshot_evidence.py': 'f84b1d48b8c31de49a03a1daa0cd25cda48eda02bc7fa027e1e9838ffdd254e7',
             'r2/verify_evidence.py': 'b4f61ebfcd5b66eaf6c112577a9e2000c3a43259433b7c1ebee25e165b17cb4d'}
LIMIT = 128 * 1024 * 1024
SOURCE_FILES = ['archive_projection.py', 'job_contract.py', 'launch_job.py', 'native_job.py',
                'prepare_job.py', 'process_guard.py', 'reconcile.py']

def strict_json(raw):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError('DUPLICATE_JSON_KEY')
            result[key] = value
        return result
    def constant(_):
        raise ValueError('NONFINITE_JSON_CONSTANT')
    def finite_float(raw_number):
        value = float(raw_number)
        if not math.isfinite(value):
            raise ValueError('NONFINITE_JSON_NUMBER')
        return value
    return json.loads(raw, object_pairs_hook=pairs, parse_constant=constant, parse_float=finite_float)

def execution_context(plan):
    return {**{k: plan[k] for k in ['consistency_protocol', 'layout', 'native_sources', 'scope', 'expected_services', 'expected_image']},
            'input_hashes': {n: plan['inputs'][n]['sha256'] for n in ['original-items.json', 'r4-configuration.json']}}

def validate_plan(plan, owner_hash, review_hash):
    import base64
    required = {'r5/' + n for n in SOURCE_FILES} | set(FROZEN_R2)
    if (plan.get('consistency_protocol') != PROTOCOL or plan.get('kind') != 'ACI0411_R5_REVIEWED_NATIVE_JOB_PLAN' or set(plan['bundle_files']) != required
            or set(plan['inputs']) != {'owner-approval.json', 'independent-review.md', 'original-items.json', 'r4-configuration.json'}):
        raise ValueError('CLOSED_REVIEWED_PLAN_REQUIRED')
    for name, row in {**plan['bundle_files'], **plan['inputs']}.items():
        raw = base64.b64decode(row['base64'], validate=True)
        if len(raw) > 1048576 or hashlib.sha256(raw).hexdigest() != row['sha256']:
            raise ValueError('BUNDLE_OR_INPUT_BYTES_CHANGED')
        if name in FROZEN_R2 and row['sha256'] != FROZEN_R2[name]:
            raise ValueError('FROZEN_R2_SOURCE_CHANGED')
    approval = strict_json(base64.b64decode(plan['inputs']['owner-approval.json']['base64']))
    if (plan['inputs']['owner-approval.json']['sha256'] != owner_hash
            or plan['inputs']['independent-review.md']['sha256'] != review_hash
            or approval.get('source_sha') != plan['source_sha'] or approval.get('run_id') != plan['run_id']
            or approval.get('bundle_sha256') != digest({k: v['sha256'] for k, v in plan['bundle_files'].items()})
            or approval.get('execution_context_sha256') != digest(execution_context(plan))
            or approval.get('review_sha256') != review_hash or approval.get('decision') != 'APPROVED'
            or approval.get('kind') != 'ACI0411_R6_INNODB_SNAPSHOT_EXECUTION_APPROVAL'
            or approval.get('scope') != plan['scope'] or approval.get('principal') != 'project_owner@ai-clinic-os'
            or type(approval.get('expires_at')) is not int or time.time() >= approval['expires_at']
            or approval.get('native_backup_connection_acknowledged') is not True
            or approval.get('transaction_snapshot_limitations_acknowledged') is not True
            or approval.get('permission_expansion_authorized') is not False
            or approval.get('global_read_lock_authorized') is not False
            or approval.get('no_global_lock_fallback') is not True
            or approval.get('existing_site_identity_only') is not True or approval.get('no_grant_or_root_fallback') is not True
            or approval.get('max_seconds') != 30 or not approval.get('decision_evidence')):
        raise ValueError('EXACT_REVIEWED_OWNER_EXECUTION_APPROVAL_REQUIRED')
    return approval

def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()

def digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()

def private_read(path, limit=1048576):
    path = Path(path)
    if not path.is_absolute() or path.resolve() != path:
        raise ValueError('PRIVATE_ABSOLUTE_NONSYMLINK_REQUIRED')
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as f:
        info = os.fstat(f.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_mode & 0o077
                or info.st_uid not in (0, os.geteuid()) or info.st_size > limit):
            raise ValueError('PRIVATE_FILE_REQUIRED')
        return f.read(limit + 1)

def write_new(path, raw):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'wb') as f:
        f.write(raw)
        f.flush()
        os.fsync(f.fileno())

def source_hash(path):
    with open(path, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def root_witness(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, 'rb') as f:
        info = os.fstat(f.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o222 or info.st_size > 16384:
            raise ValueError('IMMUTABLE_ROOT_WITNESS_REQUIRED')
        raw = f.read(16385)
    return strict_json(raw), hashlib.sha256(raw).hexdigest()

def process_identity(pid):
    return f'{pid}-' + Path(f'/proc/{pid}/stat').read_text().rsplit(')', 1)[1].split()[19]

def identity(site, cfg):
    return {'site': site, 'db_name': cfg['db_name'], 'db_user': cfg.get('db_user') or cfg['db_name'],
            'db_host': cfg.get('db_host') or '127.0.0.1', 'db_port': int(cfg.get('db_port') or 3306),
            'db_socket': cfg.get('db_socket')}

def validate_gate(m, approval, approval_hash, review_hash, now=None):
    now = time.time() if now is None else now
    if (m.get('protocol') != PROTOCOL or not re.fullmatch(r'[a-f0-9]{40}', m.get('source_sha', ''))
            or not re.fullmatch(r'[a-f0-9]{64}', m.get('key_hex', ''))
            or not re.fullmatch(r'aci0411_r5_[a-f0-9]{24}', m.get('run_id', ''))
            or set(m.get('scope', {})) != {'tenant', 'clinic', 'user'}
            or m['scope']['user'] in ('Guest', 'Administrator')
            or m.get('max_seconds') != 30 or m.get('max_bytes') != LIMIT
            or type(m.get('created_at')) is not int or type(m.get('expires_at')) is not int
            or not m['created_at'] <= now < m['expires_at'] <= m['created_at'] + 900
            or m.get('required_tables') != sorted(TABLES) or m.get('frozen_r2_sources') != FROZEN_R2):
        raise ValueError('JOB_MANIFEST_INVALID_OR_EXPIRED')
    context = m['execution_context']
    layout_fields = ['uid', 'gid', 'site_host', 'database_identity_sha256', 'native_binary_path', 'native_binary_sha256',
                     'native_binary_version', 'r4_manifest_sha256', 'r4_capture_sha256']
    if (context.get('consistency_protocol') != PROTOCOL or m['site_host'] != 'erp.internal' or m['uid'] != 1000 or m['gid'] != 1000
            or m['native_binary_path'] != '/usr/bin/mariadb-dump'
            or context['layout'] != {k: m[k] for k in layout_fields}
            or context['scope'] != m['scope'] or context['native_sources'] != m['native_sources']
            or context['input_hashes'] != {'original-items.json': m['original_items_sha256'], 'r4-configuration.json': m['r4_configuration_sha256']}):
        raise ValueError('APPROVED_EXISTING_LAYOUT_REQUIRED')
    expected = {'kind': 'ACI0411_R6_INNODB_SNAPSHOT_EXECUTION_APPROVAL', 'decision': 'APPROVED',
                'principal': 'project_owner@ai-clinic-os', 'source_sha': m['source_sha'],
                'review_sha256': review_hash, 'scope': m['scope'], 'max_seconds': 30, 'run_id': m['run_id'],
                'native_backup_connection_acknowledged': True, 'transaction_snapshot_limitations_acknowledged': True, 'permission_expansion_authorized': False,
                'global_read_lock_authorized': False, 'no_global_lock_fallback': True,
                'existing_site_identity_only': True, 'no_grant_or_root_fallback': True,
                'execution_context_sha256': digest(context),
                'bundle_sha256': digest({**{'r5/' + k: v for k, v in m['sources'].items()}, **FROZEN_R2})}
    if (any(approval.get(k) != v for k, v in expected.items())
            or approval_hash != m.get('owner_approval_sha256')
            or review_hash != m.get('review_sha256')
            or type(approval.get('expires_at')) is not int or now >= approval['expires_at']
            or not isinstance(approval.get('decision_evidence'), str) or not approval['decision_evidence']):
        raise ValueError('EXACT_REVIEWED_OWNER_EXECUTION_APPROVAL_REQUIRED')
    return m

class Journal:
    def __init__(self, path, m):
        self.path, self.m, self.previous, self.sequence = Path(path), m, '0' * 64, 0
        self.fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)

    def emit(self, event, **data):
        self.sequence += 1
        raw = {'protocol': PROTOCOL, 'run_id': self.m['run_id'], 'sequence': self.sequence,
               'previous': self.previous, 'event': event, 'epoch': time.time(),
               'monotonic_ns': time.monotonic_ns(), 'data': data}
        row = {**raw, 'hmac_sha256': hmac.new(bytes.fromhex(self.m['key_hex']), canonical(raw), hashlib.sha256).hexdigest()}
        payload = canonical(row) + b'\n'
        view = memoryview(payload)
        while view:
            written = os.write(self.fd, view)
            if written <= 0:
                raise OSError('AUDIT_WRITE_FAILED')
            view = view[written:]
        os.fsync(self.fd)
        self.previous = hashlib.sha256(canonical(row)).hexdigest()

    def close(self):
        os.close(self.fd)

def verify_journal(raw, m):
    previous, rows, last_mono, last_epoch = '0' * 64, [], -1, -1
    for line in raw.splitlines():
        row = strict_json(line)
        unsigned = {k: v for k, v in row.items() if k != 'hmac_sha256'}
        expected = hmac.new(bytes.fromhex(m['key_hex']), canonical(unsigned), hashlib.sha256).hexdigest()
        if (not hmac.compare_digest(row.get('hmac_sha256', ''), expected)
                or row.get('sequence') != len(rows) + 1 or row.get('previous') != previous
                or row.get('run_id') != m['run_id'] or row.get('protocol') != PROTOCOL
                or type(row.get('monotonic_ns')) is not int or row['monotonic_ns'] < last_mono
                or type(row.get('epoch')) not in (int, float) or row['epoch'] < last_epoch):
            raise ValueError('AUDIT_SIGNATURE_ORDER_TIME_INVALID')
        previous = hashlib.sha256(canonical(row)).hexdigest()
        last_mono, last_epoch = row['monotonic_ns'], row['epoch']
        rows.append(row)
    if [r['event'] for r in rows] != ['JOB_STARTED', 'CONFIG_BOUND', 'NATIVE_STARTED', 'NATIVE_EXITED', 'ARCHIVE_VALIDATED', 'JOB_COMPLETED']:
        raise ValueError('JOB_NOT_COMPLETED_OR_AUDIT_EVENT_SET_INVALID')
    return rows
