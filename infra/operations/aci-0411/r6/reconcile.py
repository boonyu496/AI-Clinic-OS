"""Verify a real native job chain and compare with frozen R4 observations."""
import hashlib
import json
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'r2'))
from job_contract import FLAGS, canonical, digest, private_read, source_hash, validate_gate, verify_journal, root_witness, strict_json, PROOF_BOUNDARY
from archive_projection import project_archive

def verify_job(m, manifest_hash, run):
    run = Path(run)
    approval = private_read(m['owner_approval_file'])
    if hashlib.sha256(approval).hexdigest() != m['owner_approval_sha256']:
        raise ValueError('OWNER_APPROVAL_CHANGED')
    validate_gate(m, strict_json(approval), m['owner_approval_sha256'], m['review_sha256'], now=m['created_at'])
    rows = verify_journal(private_read(run / 'audit.jsonl'), m)
    start, bound, native, exited, archive_event, completed = rows
    n, x, a, c = native['data'], exited['data'], archive_event['data'], completed['data']
    argv = n.get('effective_argv', [])
    witness, witness_hash = root_witness(run / 'host-witness-ack.json')
    observed = witness['observation']
    from native_job import native_argv
    database = bound['data'].get('database_identity', {})
    if (start['data'].get('manifest_sha256') != manifest_hash or start['data'].get('source_sha') != m['source_sha']
            or start['data'].get('scope') != m['scope'] or bound['data'].get('native_sources') != m['native_sources']
            or bound['data'].get('database_identity_sha256') != m['database_identity_sha256']
            or digest(database) != m['database_identity_sha256']
            or argv != native_argv(m['native_binary_path'], run / 'native-client.cnf', database)
            or n.get('exe_sha256') != m['native_binary_sha256'] or n.get('uid') != m['uid']
            or observed.get('native_identity') != n.get('identity') or observed.get('native_exe_sha256') != n.get('exe_sha256')
            or observed.get('native_argv_sha256') != digest(argv) or observed.get('manifest_sha256') != manifest_hash
            or observed.get('run_id') != m['run_id'] or x.get('host_witness_sha256') != witness_hash
            or not isinstance(argv, list) or len(argv) not in (len(FLAGS) + 5, len(FLAGS) + 6)
            or argv[0] != m['native_binary_path'] or argv[1] != '--defaults-file=' + str(run / 'native-client.cnf')
            or argv[-len(FLAGS)-1:-1] != FLAGS or not argv[2].startswith('--user=')
            or any('--password' in arg or '--force' in arg for arg in argv)
            or x.get('exit_code') != 0 or x.get('gzip_close_and_fsync_completed') is not True
            or x.get('guard', {}).get('reason') != 'NATIVE_EXITED'
            or x['guard'].get('native_identity') != n.get('identity')
            or c.get('method') != 'NATIVE_INNODB_SINGLE_TRANSACTION' or c.get('single_transaction') is not True
            or c.get('proof_boundary') != PROOF_BOUNDARY
            or c.get('history_read_authorized') is not False or c.get('historical_cache_freshness_proven') is not False):
        raise ValueError('NATIVE_EXECUTION_PROVENANCE_OR_TRANSACTION_MODE_INVALID')
    if not argv[-1] or argv[-1].startswith('-') or x.get('stderr_sha256') != source_hash(run / 'native.stderr'):
        raise ValueError('NATIVE_TARGET_OR_STDERR_CHANGED')
    if (exited['monotonic_ns'] > n['deadline_monotonic_ns'] or strict_json(private_read(run / 'guard.json')) != x['guard']
            or x['archive_sha256'] != a.get('archive_sha256') or x['archive_sha256'] != c.get('archive_sha256')
            or source_hash(run / 'snapshot.json') != a.get('snapshot_sha256')):
        raise ValueError('NATIVE_DEADLINE_OR_ARTIFACT_CHAIN_INVALID')
    original_raw = private_read(m['original_items_file'])
    if hashlib.sha256(original_raw).hexdigest() != m['original_items_sha256']:
        raise ValueError('FROZEN_ORIGINAL_ITEMS_CHANGED')
    original = strict_json(original_raw)
    if original.get('scope') != {k: v for k, v in m['scope'].items() if k != 'user'}:
        raise ValueError('FROZEN_ORIGINAL_SCOPE_CHANGED')
    snapshot = project_archive(run / 'archive.sql.gz', x['archive_sha256'], m['scope'],
                    [{'item_code': v['item_code'], 'stock_uom': v['stock_uom']} for v in original['items']])
    if (digest(snapshot['table_inventory']) != a.get('table_inventory_sha256') or snapshot['required_tables'] != a.get('required_tables')
            or digest(snapshot['non_snapshot_objects']) != a.get('non_snapshot_objects_sha256')):
        raise ValueError('TABLE_COMMITMENTS_CHANGED')
    snapshot['cutoff'] = {'kind': 'NATIVE_INNODB_TRANSACTION_START_WITHIN_JOB_INTERVAL_SCHEMA_STABILITY_UNPROVEN',
                          'started_at_epoch': start['epoch'], 'finished_at_epoch': exited['epoch'],
                          'exact_server_timestamp_proven': False}
    return snapshot

def reconcile(manifest_path, manifest_hash):
    raw = private_read(manifest_path)
    if hashlib.sha256(raw).hexdigest() != manifest_hash:
        raise ValueError('MANIFEST_HASH_CHANGED')
    m = strict_json(raw)
    snapshot = verify_job(m, manifest_hash, Path(manifest_path).parent)
    from request_evidence import load
    from verify_evidence import verify, compare_snapshot
    for key in ['r4_manifest', 'r4_capture', 'r4_configuration']:
        if source_hash(m[key + '_file']) != m[key + '_sha256']:
            raise ValueError('FROZEN_R4_INPUT_CHANGED')
    old_m = load(m['r4_manifest_file'], historic=True)
    captured = strict_json(private_read(m['r4_capture_file'], 16 * 1048576))
    configuration = strict_json(private_read(m['r4_configuration_file']))
    observation = verify(old_m, captured['receipts'], captured['transcript']['requests'], captured['inventory'],
                          old_m.get('observer_source_sha256', source_hash(Path(__file__).parent.parent / 'r2/request_evidence.py')))
    equivalence = compare_snapshot(snapshot, captured['receipts'], configuration)
    return {'state': 'NEW_TRANSACTION_DUMP_AND_PRIOR_R4_VALUES_VERIFIED_SCHEMA_STABILITY_UNPROVEN',
            'snapshot_id': snapshot['snapshot_id'], 'archive_sha256': snapshot['archive_sha256'],
            'method': 'NATIVE_INNODB_SINGLE_TRANSACTION', 'single_transaction': True,
            'proof_boundary': dict(PROOF_BOUNDARY),
            'native_cutoff': snapshot['cutoff'], 'required_tables_complete': True,
            'entire_database_catalog_visibility_proven': False,
            'prior_R4_request_observations': observation,
            'value_equivalence': equivalence, 'old_R4_database_freshness_proven': False,
            'old409_database_freshness_proven': False, 'history_must_use_same_immutable_archive': True,
            'history_rows_exported': 0, 'history_read_authorized': False,
            'all400requirements_proven': False, 'whole411_closed': False}
