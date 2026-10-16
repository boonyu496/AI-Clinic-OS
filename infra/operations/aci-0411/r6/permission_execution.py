"""Single-use private observation envelope. No login, backup or service changes.

Run inside the already approved ERP container as UID 1000. Approval is an
externally supplied owner decision, not a claim manufactured by this module.
The operator must also witness the fixed container/services before and after.
"""
import argparse
import hashlib
import multiprocessing
import os
from pathlib import Path
import re
import stat
import sys
import time

BASE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE / 'r5'))
sys.path.insert(0, str(BASE / 'r2'))
from job_contract import canonical, strict_json, private_read, write_new
from native_configuration import collect as configuration_window
from native_permission_metadata import collect_native_permission_metadata
from permission_native_reader import PermissionNativeReader, MAX_SECONDS, MAX_REQUESTS, MAX_TOTAL_BYTES
from permission_projection import CONTRACT_RAW_SHA256, CONTRACT_DOCTYPES

SCOPE_HASH = 'bd8581f0b199624b0acfbde0d86f881eeb314058e6335600479b5748eee6b675'
ITEMS_RAW_HASH = '4c2cb417806134f85bdada369bcc8bc5f7647687992bf821606761def928a4f7'
SCOPE_SOURCE_HASH = '806cac8a4a7a3cf726adf7fabc7ef0ce0c6ee8dcf1b3eb0f7044a0a3239084fb'
REFERENCE_RAW_HASH = 'd2fe0c1b46aa092b55a87042ce8b270d59ca9258a44c4dc5fcdc43f0096fc0c2'
SOURCE_PATHS = ('worker_snapshot.py', 'r2/snapshot_evidence.py', 'r2/native_configuration.py',
                'r5/job_contract.py', 'r6/archive_projection.py', 'r6/permission_projection.py',
                'r6/native_permission_metadata.py', 'r6/permission_native_reader.py', 'r6/permission_execution.py')
WATCHDOG_SECONDS = 120


def digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def sources():
    return {p: hashlib.sha256((BASE / p).read_bytes()).hexdigest() for p in SOURCE_PATHS}


def container_context(native_paths):
    if os.geteuid() != 1000:
        raise ValueError('EXISTING_UID1000_REQUIRED')
    if (not isinstance(native_paths, list) or len(native_paths) != 19 or len(set(native_paths)) != 19
            or any(not re.fullmatch(r'frappe/[A-Za-z0-9_/]+\.py', x) or '..' in x for x in native_paths)):
        raise ValueError('NATIVE_SOURCE_PATH_SCOPE_REQUIRED')
    root = Path('/home/frappe/frappe-bench/apps/frappe')
    hashes = {p: hashlib.sha256((root / p).read_bytes()).hexdigest() for p in native_paths}
    processes = []
    for folder in Path('/proc').iterdir():
        if not folder.name.isdigit():
            continue
        try:
            command = (folder / 'cmdline').read_bytes()
            if b'gunicorn' not in command:
                continue
            fields = (folder / 'stat').read_text().rsplit(')', 1)[1].split()
            processes.append({'identity': folder.name + '-' + fields[19], 'ppid': int(fields[1]),
                              'command_sha256': hashlib.sha256(command).hexdigest()})
        except FileNotFoundError:
            continue
    if len(processes) != 3:
        raise ValueError('EXISTING_GUNICORN_GENERATION_REQUIRED')
    return {'uid': 1000, 'native_sources': hashes, 'gunicorn_processes': sorted(processes, key=lambda x: x['identity'])}


def validate(manifest, approval, envelope_review_hash):
    keys = {'kind', 'observation_id', 'source_sha', 'collector_review_sha256', 'not_after_epoch',
            'scope_sha256', 'source_files', 'container_context', 'max_seconds', 'max_requests', 'max_total_bytes', 'private_parent'}
    if (not isinstance(manifest, dict) or set(manifest) != keys
            or manifest['kind'] != 'ACI0411_NATIVE_PERMISSION_OBSERVATION_V1'
            or not all(isinstance(manifest[k], str) for k in ('observation_id', 'source_sha', 'collector_review_sha256'))
            or not re.fullmatch(r'aci0411_permission_[a-f0-9]{24}', manifest['observation_id'])
            or not re.fullmatch(r'[a-f0-9]{40}', manifest['source_sha'])
            or not re.fullmatch(r'[a-f0-9]{64}', manifest['collector_review_sha256'])
            or manifest['scope_sha256'] != SCOPE_HASH or manifest['source_files'] != sources()
            or not isinstance(manifest['private_parent'], str) or not Path(manifest['private_parent']).is_absolute()
            or type(manifest['not_after_epoch']) is not int or not time.time() < manifest['not_after_epoch'] <= time.time() + 86400
            or manifest['max_seconds'] != MAX_SECONDS or manifest['max_requests'] != MAX_REQUESTS
            or manifest['max_total_bytes'] != MAX_TOTAL_BYTES):
        raise ValueError('EXACT_PERMISSION_EXECUTION_MANIFEST_REQUIRED')
    context = manifest['container_context']
    if (not isinstance(context, dict) or set(context) != {'uid', 'native_sources', 'gunicorn_processes'}
            or context['uid'] != 1000 or not isinstance(context['native_sources'], dict)
            or len(context['native_sources']) != 19
            or any(not isinstance(k, str) or not isinstance(v, str) or not re.fullmatch('[a-f0-9]{64}', v)
                   for k, v in context['native_sources'].items())
            or not isinstance(context['gunicorn_processes'], list) or len(context['gunicorn_processes']) != 3):
        raise ValueError('EXACT_PERMISSION_CONTAINER_CONTEXT_REQUIRED')
    expected = {'kind': 'ACI0411_PERMISSION_EXECUTION_OWNER_APPROVAL', 'principal': 'project_owner@ai-clinic-os',
                'decision': 'APPROVED', 'manifest_sha256': digest(manifest), 'source_sha': manifest['source_sha'],
                'envelope_review_sha256': envelope_review_hash, 'one_attempt_only': True,
                'existing_uid1000_and_admin_session_only': True, 'native_get_side_effects_acknowledged': True,
                'private_receipt_and_session_lifecycle_acknowledged': True, 'no_history_or_business_write_authorization': True}
    if (not isinstance(envelope_review_hash, str) or not re.fullmatch('[a-f0-9]{64}', envelope_review_hash) or approval != expected):
        raise ValueError('EXACT_PERMISSION_OWNER_APPROVAL_REQUIRED')


def original_inputs(items_raw, scope_raw, reference_raw):
    for raw, expected in [(items_raw, ITEMS_RAW_HASH), (scope_raw, SCOPE_SOURCE_HASH), (reference_raw, REFERENCE_RAW_HASH)]:
        if hashlib.sha256(raw).hexdigest() != expected:
            raise ValueError('ORIGINAL_PERMISSION_INPUT_RAW_REQUIRED')
    basis, capture, reference = map(strict_json, (items_raw, scope_raw, reference_raw))
    scope = capture['manifest_without_key']['scope']
    if digest(scope) != SCOPE_HASH or basis['scope'] != {k: scope[k] for k in ('tenant', 'clinic')}:
        raise ValueError('ORIGINAL_PERMISSION_SCOPE_REQUIRED')
    items = [{'item_code': x['item_code'], 'stock_uom': x['stock_uom']} for x in basis['items']]
    if len(items) != 3 or len({x['item_code'] for x in items}) != 3 or reference['scope'] != scope or reference['before'] != reference['after']:
        raise ValueError('ORIGINAL_PERMISSION_REFERENCE_REQUIRED')
    return {'scope': {k: scope[k] for k in ('tenant', 'clinic')}, 'subject_user': scope['user'], 'items': items}, reference['before']


def _sync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def execute(manifest, approval, envelope_review_hash, parent, session_file, items_raw, scope_raw, reference_raw):
    validate(manifest, approval, envelope_review_hash)
    if os.geteuid() != 1000:
        raise ValueError('EXISTING_UID1000_REQUIRED')
    inputs, reference = original_inputs(items_raw, scope_raw, reference_raw)
    parent = Path(parent)
    info = parent.lstat()
    if str(parent) != manifest['private_parent'] or not parent.is_absolute() or parent.resolve() != parent or not stat.S_ISDIR(info.st_mode) or info.st_uid != 1000 or info.st_mode & 0o077:
        raise ValueError('PRIVATE_EXISTING_PERMISSION_PARENT_REQUIRED')
    run = parent / manifest['observation_id']
    os.mkdir(run, 0o700)  # A consumed attempt is never retried, including failures.
    _sync_dir(parent)
    started, reader = time.time(), None
    try:
        write_new(run / 'started.json', canonical({'manifest_sha256': digest(manifest), 'started_at_epoch': started}))
        _sync_dir(run)
        paths = sorted(manifest['container_context']['native_sources'])
        if container_context(paths) != manifest['container_context']:
            raise ValueError('PERMISSION_RUNTIME_CONTEXT_DRIFT')
        session = strict_json(private_read(session_file, 16384))
        if not isinstance(session, dict) or set(session) != {'sid'}:
            raise ValueError('EXPLICIT_EXISTING_PRIVATE_SESSION_REQUIRED')
        reader = PermissionNativeReader(inputs, session['sid'], manifest['observation_id'],
                                        min(started + MAX_SECONDS, manifest['not_after_epoch']))
        before = configuration_window(inputs, reader)
        if before['before'] != reference or before['after'] != reference:
            raise ValueError('PERMISSION_ORIGINAL_CONFIGURATION_DRIFT')
        scope = {**inputs['scope'], 'user': inputs['subject_user']}
        observation = collect_native_permission_metadata({'contract_raw_sha256': CONTRACT_RAW_SHA256,
                    'target_doctypes': list(CONTRACT_DOCTYPES)}, scope, SCOPE_HASH, reader)
        after = configuration_window(inputs, reader)
        if after['before'] != reference or after['after'] != reference:
            raise ValueError('PERMISSION_ORIGINAL_CONFIGURATION_DRIFT')
        if container_context(paths) != manifest['container_context'] or sources() != manifest['source_files']:
            raise ValueError('PERMISSION_RUNTIME_OR_SOURCE_DRIFT')
        reader.remaining()
        private = {'kind': 'ACI0411_CONTAINER_PERMISSION_OBSERVATION', 'manifest_sha256': digest(manifest),
                   'status': 'CONTAINER_COMPLETE_AWAITING_EXTERNAL_HOST_WITNESS_AND_INDEPENDENT_REVIEW',
                   'before': before, 'observation': observation, 'after': after,
                   'request_count': len(reader.requests), 'response_bytes': reader.total_bytes,
                   'finished_at_epoch': time.time(), 'host_services_verified_by_this_module': False,
                   'history_read_authorized': False}
        raw = canonical(private)
        if len(raw) > 8 * 1024 * 1024:
            raise ValueError('PERMISSION_PRIVATE_RECEIPT_SIZE')
        write_new(run / 'receipt.json', raw)
        _sync_dir(run)
        if private_read(run / 'receipt.json', 8 * 1024 * 1024) != raw:
            raise ValueError('PERMISSION_RECEIPT_READBACK_FAILED')
        return {'status': private['status'], 'observation_id': manifest['observation_id'],
                'private_receipt_sha256': hashlib.sha256(raw).hexdigest(), 'collector_summary': observation['summary'],
                'request_count': len(reader.requests), 'response_bytes': reader.total_bytes,
                'host_services_verified_by_this_module': False, 'history_read_authorized': False}
    except Exception:
        # The attempt and any partial receipt remain. Do not log exception text
        # or auto-retry; a missing failure receipt is itself an evidence failure.
        write_new(run / 'failed.json', canonical({'status': 'FAILED_CLOSED_NO_RETRY', 'manifest_sha256': digest(manifest),
                                                'native_requests': reader.requests if reader is not None else []}))
        _sync_dir(run)
        raise ValueError('PERMISSION_OBSERVATION_FAILED_CLOSED') from None


def _child(connection, args):
    try:
        result = execute(*args)
        run = Path(args[3]) / args[0]['observation_id']
        write_new(run / 'summary.json', canonical(result))
        _sync_dir(run)
        connection.send(True)
    except Exception:
        connection.send(False)
    finally:
        connection.close()


def execute_guarded(*args):
    # A socket can trickle forever despite a per-read timeout. The independent
    # parent bounds the entire child, including headers and body reads.
    manifest, approval, review, parent, _, items, scope, reference = args
    validate(manifest, approval, review)
    original_inputs(items, scope, reference)
    if os.geteuid() != 1000:
        raise ValueError('EXISTING_UID1000_REQUIRED')
    parent = Path(parent)
    info = parent.lstat()
    if str(parent) != manifest['private_parent'] or not parent.is_absolute() or parent.resolve() != parent or not stat.S_ISDIR(info.st_mode) or info.st_uid != 1000 or info.st_mode & 0o077:
        raise ValueError('PRIVATE_EXISTING_PERMISSION_PARENT_REQUIRED')
    guard = parent / (manifest['observation_id'] + '.guard.json')
    write_new(guard, canonical({'manifest_sha256': digest(manifest), 'started_at_epoch': time.time()}))
    _sync_dir(parent)
    ctx = multiprocessing.get_context('fork')
    receiver, sender = ctx.Pipe(duplex=False)
    process = ctx.Process(target=_child, args=(sender, args))
    process.start()
    sender.close()
    completed, timed_out = False, False
    try:
        if receiver.poll(max(0, min(WATCHDOG_SECONDS, manifest['not_after_epoch'] - time.time()))):
            try:
                completed = receiver.recv() is True
            except EOFError:
                completed = False
        else:
            timed_out = True
    finally:
        receiver.close()
        process.join(0.1)
        if process.is_alive():
            process.terminate()
            process.join(2)
        if process.is_alive():
            process.kill()
            process.join(1)
    stopped = not process.is_alive()
    write_new(parent / (manifest['observation_id'] + '.guard-result.json'),
              canonical({'manifest_sha256': digest(manifest), 'child_stopped': stopped,
                         'child_exit_code': process.exitcode, 'watchdog_expired': timed_out,
                         'child_reported_complete': completed}))
    _sync_dir(parent)
    if not completed or process.exitcode != 0 or not stopped:
        # Never return an otherwise-present receipt after a watchdog failure.
        raise ValueError('PERMISSION_CHILD_FAILED_OR_WATCHDOG_EXPIRED')
    run = Path(parent) / manifest['observation_id']
    return strict_json(private_read(run / 'summary.json', 1048576))


def main():
    parser = argparse.ArgumentParser(description='Single approved permission observation; GET only')
    for name in ('manifest', 'manifest-sha256', 'approval', 'approval-sha256', 'review-sha256', 'parent',
                 'session', 'original-items', 'scope-source', 'reference-configuration'):
        parser.add_argument('--' + name, required=True)
    args = parser.parse_args()
    try:
        manifest_raw, approval_raw = private_read(args.manifest), private_read(args.approval)
        if hashlib.sha256(manifest_raw).hexdigest() != args.manifest_sha256 or hashlib.sha256(approval_raw).hexdigest() != args.approval_sha256:
            raise ValueError('PINNED_MANIFEST_AND_APPROVAL_REQUIRED')
        result = execute_guarded(strict_json(manifest_raw), strict_json(approval_raw), args.review_sha256,
                                 args.parent, args.session, private_read(args.original_items),
                                 private_read(args.scope_source), private_read(args.reference_configuration))
        print(canonical(result).decode())
    except Exception:
        print('{"status":"FAILED_CLOSED_NO_RETRY"}')
        raise SystemExit(1) from None


if __name__ == '__main__':
    main()
