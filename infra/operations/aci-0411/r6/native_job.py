"""ERP-configured native dump job. No SQL API, DB driver, Redis or ERP restart.

Only the fixed native backup executable opens the approved backup connection.
InnoDB single-transaction candidate only: no global lock or permission fallback.
Concurrent DDL is not excluded; no actual execution is authorized by this code.
"""
import gzip
import hashlib
import json
import os
from pathlib import Path
import selectors
import signal
import stat
import subprocess
import sys
import time
from job_contract import (FLAGS, LIMIT, Journal, canonical, digest, identity, private_read,
                          process_identity, source_hash, validate_gate, write_new, root_witness, strict_json, SOURCE_FILES, PROOF_BOUNDARY, PROTOCOL)

def validate_sources(m):
    root = Path(__file__).resolve().parent
    if set(m['sources']) != set(SOURCE_FILES):
        raise ValueError('CLOSED_SOURCE_SET_REQUIRED')
    for name, expected in m['sources'].items():
        path = root / name
        if path.is_symlink() or path.stat().st_uid != 0 or path.stat().st_mode & 0o222 or source_hash(path) != expected:
            raise ValueError('IMMUTABLE_SOURCE_HASH_REQUIRED')
    for relative, expected in m['frozen_r2_sources'].items():
        path = root.parent / relative
        if path.resolve() != path or source_hash(path) != expected:
            raise ValueError('FROZEN_R2_SOURCE_CHANGED')

def configuration(m):
    if any(k.startswith('FRAPPE_DB_') and v for k, v in os.environ.items()):
        raise ValueError('NATIVE_CONFIG_ENV_OVERRIDE_NOT_APPROVED')
    sites = Path('/home/frappe/frappe-bench/sites')
    site = sites / m['site_host']
    originals, cfg = {}, {}
    for path in [sites / 'common_site_config.json', site / 'site_config.json']:
        if path.resolve() != path:
            raise ValueError('NATIVE_CONFIG_SYMLINK')
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd, 'rb') as f:
            meta = os.fstat(f.fileno())
            if not stat.S_ISREG(meta.st_mode) or meta.st_uid not in (0, os.geteuid()) or meta.st_mode & 0o022 or meta.st_size > 1048576:
                raise ValueError('NATIVE_CONFIG_LAYOUT_INVALID')
            raw = f.read(1048577)
        value = strict_json(raw)
        if not isinstance(value, dict) or value.get('extra_config'):
            raise ValueError('NATIVE_EXTRA_CONFIG_HOOK_FORBIDDEN')
        cfg.update(value)
        originals[str(path)] = hashlib.sha256(raw).hexdigest()
    app = Path('/home/frappe/frappe-bench/apps/frappe')
    for relative, expected in m['native_sources'].items():
        path = app / relative
        if path.resolve() != path or source_hash(path) != expected:
            raise ValueError('NATIVE_CONFIG_IMPLEMENTATION_CHANGED')
    # Read the fixed site files directly. The native config API supports
    # extra_config callbacks; never invoke those callbacks or initialize Frappe.
    if (cfg.get('db_type') or 'mariadb') != 'mariadb' or digest(identity(m['site_host'], cfg)) != m['database_identity_sha256']:
        raise ValueError('NATIVE_DATABASE_IDENTITY_CHANGED')
    if not isinstance(cfg.get('db_password'), str) or not cfg['db_password'] or '\0' in cfg['db_password']:
        raise ValueError('EXISTING_NATIVE_CREDENTIAL_REQUIRED')
    return cfg, originals

def native_argv(binary, defaults, native_identity):
    import re
    if (not re.fullmatch(r'[A-Za-z0-9_]+', native_identity['db_name'])
            or not isinstance(native_identity['db_user'], str) or not native_identity['db_user']):
        raise ValueError('NATIVE_IDENTITY_LAYOUT_INVALID')
    target = ['--user=' + native_identity['db_user']]
    if native_identity['db_socket']:
        target += ['--socket=' + native_identity['db_socket']]
    else:
        target += ['--host=' + native_identity['db_host'], '--port=' + str(native_identity['db_port'])]
    return [str(binary), '--defaults-file=' + str(defaults), *target, *FLAGS, native_identity['db_name']]

def password_option(password):
    if len(password) > 4096 or '\0' in password:
        raise ValueError('NATIVE_PASSWORD_LAYOUT_INVALID')
    escaped = password.replace('\\', '\\\\').replace('"', '\\"').replace('\r', '\\r').replace('\n', '\\n')
    return ('[client]\npassword="' + escaped + '"\n').encode()

def stream_native(argv, run, executable_fd=None, max_seconds=30, max_bytes=LIMIT, journal=None, require_root_witness=False):
    """Bounded process transport, also exercised with a synthetic subprocess."""
    run = Path(run)
    deadline = time.monotonic_ns() + int(max_seconds * 1_000_000_000)
    environment = {'PATH': '/usr/bin:/bin', 'LANG': 'C.UTF-8', 'HOME': str(run)}
    options = {'executable': f'/proc/self/fd/{executable_fd}', 'pass_fds': (executable_fd,)} if executable_fd is not None else {}
    # Even an early privilege refusal or missing root witness retains private
    # native stderr. An empty partial archive is always a failure artifact.
    write_new(run / 'archive.partial.sql.gz', b'')
    write_new(run / 'native.stderr', b'')
    from process_guard import bind_parent_death
    parent = os.getpid()
    native = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              env=environment, start_new_session=True, preexec_fn=lambda: bind_parent_death(parent), **options)
    guard = None
    expanded, stderr_size, native_info = 0, 0, None
    try:
        native_id = process_identity(native.pid)
        actual = Path(f'/proc/{native.pid}/exe')
        actual_argv = Path(f'/proc/{native.pid}/cmdline').read_bytes().split(b'\0')[:-1]
        if actual_argv != [os.fsencode(x) for x in argv]:
            raise ValueError('NATIVE_EFFECTIVE_ARGV_CHANGED')
        if executable_fd is not None:
            opened, running = os.fstat(executable_fd), actual.stat()
            if (opened.st_dev, opened.st_ino) != (running.st_dev, running.st_ino):
                raise ValueError('NATIVE_PROCESS_EXECUTABLE_CHANGED')
        native_info = {'identity': native_id, 'exe_sha256': source_hash(actual),
                       'effective_argv': argv, 'uid': os.geteuid(), 'deadline_monotonic_ns': deadline}
        guard = subprocess.Popen([sys.executable, '-B', str(Path(__file__).with_name('process_guard.py')),
             str(native.pid), native_id, str(os.getpid()), process_identity(os.getpid()), str(deadline), str(run / 'guard.json')],
             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
             close_fds=True, start_new_session=True)
        if journal:
            journal.emit('NATIVE_STARTED', **native_info)
        witness_hash = None
        if require_root_witness:
            while not (run / 'host-witness-ack.json').exists():
                if native.poll() is not None:
                    raise ValueError('NATIVE_EXITED_BEFORE_LIVE_ROOT_WITNESS')
                if time.monotonic_ns() >= deadline:
                    raise ValueError('LIVE_ROOT_PROCESS_WITNESS_REQUIRED')
                time.sleep(.01)
            witness, witness_hash = root_witness(run / 'host-witness-ack.json')
            data = witness['observation']
            if (data.get('native_identity') != native_id or data.get('native_argv_sha256') != digest(argv)
                    or data.get('native_exe_sha256') != native_info['exe_sha256']
                    or data.get('run_id') != journal.m['run_id']
                    or data.get('manifest_sha256') != source_hash(run / 'manifest.json')):
                raise ValueError('ROOT_NATIVE_PROCESS_WITNESS_MISMATCH')
        outfd = os.open(run / 'archive.partial.sql.gz', os.O_WRONLY | os.O_NOFOLLOW)
        errfd = os.open(run / 'native.stderr', os.O_WRONLY | os.O_NOFOLLOW)
        selector = selectors.DefaultSelector()
        selector.register(native.stdout, selectors.EVENT_READ, 'out')
        selector.register(native.stderr, selectors.EVENT_READ, 'err')
        with os.fdopen(outfd, 'wb') as output, os.fdopen(errfd, 'wb') as errors:
            with gzip.GzipFile(fileobj=output, mode='wb', mtime=0) as compressed:
                while selector.get_map():
                    if time.monotonic_ns() >= deadline:
                        raise ValueError('NATIVE_JOB_TIME_LIMIT')
                    for key, _ in selector.select(.02):
                        chunk = os.read(key.fileobj.fileno(), 65536)
                        if not chunk:
                            selector.unregister(key.fileobj)
                            continue
                        if key.data == 'out':
                            expanded += len(chunk)
                            if expanded > max_bytes:
                                raise ValueError('NATIVE_DUMP_SIZE_LIMIT')
                            compressed.write(chunk)
                            if output.tell() > max_bytes:
                                raise ValueError('COMPRESSED_DUMP_SIZE_LIMIT')
                        else:
                            stderr_size += len(chunk)
                            if stderr_size > 1048576:
                                raise ValueError('NATIVE_STDERR_SIZE_LIMIT')
                            errors.write(chunk)
            output.flush(); os.fsync(output.fileno())
            errors.flush(); os.fsync(errors.fileno())
        selector.close()
        exit_code = native.wait(timeout=2)
        guard.wait(timeout=2)
        guard_result = strict_json(private_read(run / 'guard.json'))
        if exit_code != 0 or guard_result['reason'] != 'NATIVE_EXITED':
            raise ValueError('NATIVE_DUMP_FAILED_OR_WATCHDOG_FIRED')
        result = {'exit_code': exit_code, 'expanded_bytes': expanded, 'stderr_bytes': stderr_size,
                  'stderr_sha256': source_hash(run / 'native.stderr'), 'gzip_close_and_fsync_completed': True,
                  'guard': guard_result, 'native_process': native_info,
                  'host_witness_sha256': witness_hash,
                  'archive_sha256': source_hash(run / 'archive.partial.sql.gz')}
        if journal:
            journal.emit('NATIVE_EXITED', **{k: v for k, v in result.items() if k != 'native_process'})
        return result
    finally:
        if native.poll() is None:
            try:
                os.killpg(native.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        native.wait(timeout=3)
        # Preserve bounded unread errors on every exception path (including
        # witness failures before the regular selector loop exists).
        os.set_blocking(native.stderr.fileno(), False)
        fd = os.open(run / 'native.stderr', os.O_WRONLY | os.O_APPEND | os.O_NOFOLLOW)
        with os.fdopen(fd, 'ab') as errors:
            remaining = max(0, 1048576 - os.fstat(errors.fileno()).st_size)
            while remaining:
                try:
                    chunk = os.read(native.stderr.fileno(), min(65536, remaining))
                except BlockingIOError:
                    break
                if not chunk:
                    break
                errors.write(chunk); remaining -= len(chunk)
            errors.flush(); os.fsync(errors.fileno())
        native.stdout.close(); native.stderr.close()
        if guard is not None:
            try:
                guard.wait(timeout=3)
            except subprocess.TimeoutExpired:
                guard.kill(); guard.wait()

def run(manifest_path, expected_manifest_sha256, owner_approval_sha256, review_sha256):
    raw = private_read(manifest_path)
    if hashlib.sha256(raw).hexdigest() != expected_manifest_sha256:
        raise ValueError('PINNED_JOB_MANIFEST_MISMATCH')
    m = strict_json(raw)
    approval_raw = private_read(m['owner_approval_file'])
    if hashlib.sha256(approval_raw).hexdigest() != owner_approval_sha256:
        raise ValueError('PINNED_OWNER_DECISION_MISMATCH')
    validate_gate(m, strict_json(approval_raw), owner_approval_sha256, review_sha256)
    validate_sources(m)
    run = Path(manifest_path).parent
    info = run.stat()
    if (run.resolve() != run or info.st_uid != os.geteuid() or info.st_mode & 0o077
            or os.geteuid() != m['uid'] or os.getegid() != m['gid']):
        raise ValueError('PRIVATE_NATIVE_JOB_OWNER_REQUIRED')
    journal = Journal(run / 'audit.jsonl', m)
    auth = run / 'native-client.cnf'
    binary_fd = None
    try:
        journal.emit('JOB_STARTED', manifest_sha256=expected_manifest_sha256, source_sha=m['source_sha'], scope=m['scope'])
        cfg, config_hashes = configuration(m)
        journal.emit('CONFIG_BOUND', database_identity_sha256=m['database_identity_sha256'], database_identity=identity(m['site_host'], cfg), native_sources=m['native_sources'], config_hashes=config_hashes)
        binary = Path(m['native_binary_path'])
        if binary.resolve() != binary:
            raise ValueError('NATIVE_BINARY_CANONICAL_PATH_REQUIRED')
        binary_fd = os.open(binary, os.O_RDONLY | os.O_NOFOLLOW)
        meta = os.fstat(binary_fd)
        try:
            capability = os.getxattr(binary_fd, 'security.capability')
        except OSError as error:
            import errno
            if error.errno not in (errno.ENODATA, errno.ENOTSUP):
                raise
            capability = b''
        if not stat.S_ISREG(meta.st_mode) or meta.st_mode & 0o6022 or capability:
            raise ValueError('NONPRIVILEGED_IMMUTABLE_NATIVE_EXECUTABLE_REQUIRED')
        with os.fdopen(os.dup(binary_fd), 'rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != m['native_binary_sha256']:
                raise ValueError('NATIVE_BINARY_HASH_CHANGED')
        write_new(auth, password_option(cfg['db_password']))
        argv = native_argv(binary, auth, identity(m['site_host'], cfg))
        result = stream_native(argv, run, binary_fd, journal=journal, require_root_witness=True)
        if any(source_hash(p) != h for p, h in config_hashes.items()):
            raise ValueError('NATIVE_CONFIG_CHANGED_DURING_JOB')
        from archive_projection import project_archive
        archive = run / 'archive.partial.sql.gz'
        original = strict_json(private_read(m['original_items_file']))
        if source_hash(m['original_items_file']) != m['original_items_sha256']:
            raise ValueError('FROZEN_ORIGINAL_ITEMS_CHANGED')
        if original.get('scope') != {k: v for k, v in m['scope'].items() if k != 'user'}:
            raise ValueError('FROZEN_ORIGINAL_ITEM_SCOPE_CHANGED')
        projection = project_archive(archive, result['archive_sha256'], m['scope'],
                        [{'item_code': x['item_code'], 'stock_uom': x['stock_uom']} for x in original['items']])
        projection['cutoff'] = {'kind': 'NATIVE_INNODB_TRANSACTION_START_WITHIN_JOB_INTERVAL_SCHEMA_STABILITY_UNPROVEN',
                                'exact_server_timestamp_proven': False}
        write_new(run / 'snapshot.json', canonical(projection) + b'\n')
        journal.emit('ARCHIVE_VALIDATED', archive_sha256=result['archive_sha256'], snapshot_sha256=source_hash(run / 'snapshot.json'),
                     table_inventory_sha256=digest(projection['table_inventory']), required_tables=sorted(projection['required_tables']),
                     non_snapshot_objects_sha256=digest(projection['non_snapshot_objects']))
        os.link(archive, run / 'archive.sql.gz', follow_symlinks=False)
        archive.unlink()
        journal.emit('JOB_COMPLETED', archive_sha256=result['archive_sha256'], method='NATIVE_INNODB_SINGLE_TRANSACTION',
                     single_transaction=True, proof_boundary=dict(PROOF_BOUNDARY), history_read_authorized=False, historical_cache_freshness_proven=False)
        return {'status': 'NATIVE_JOB_COMPLETED_REVIEW_REQUIRED', 'archive_sha256': result['archive_sha256'],
                'consistency_protocol': PROTOCOL, 'method': 'NATIVE_INNODB_SINGLE_TRANSACTION',
                'single_transaction': True, 'proof_boundary': dict(PROOF_BOUNDARY),
                'required_tables': len(projection['required_tables']), 'snapshot_tables_in_archive': len(projection['table_inventory']),
                'non_snapshot_tables': len(projection['non_snapshot_objects']['tables']),
                'sequences': len(projection['non_snapshot_objects']['sequences']),
                'entire_database_catalog_visibility_proven': False, 'history_read_authorized': False}
    except Exception as error:
        code = str(error) if isinstance(error, ValueError) and str(error).isupper() else 'NATIVE_JOB_INTERNAL_FAILURE'
        journal.emit('JOB_FAILED', code=code, history_read_authorized=False)
        return {'status': 'FAILED', 'code': code, 'history_read_authorized': False}
    finally:
        if binary_fd is not None:
            os.close(binary_fd)
        try:
            auth.unlink()
        except FileNotFoundError:
            pass
        journal.close()

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    for name in ['manifest', 'manifest-sha256', 'owner-approval-sha256', 'review-sha256']:
        parser.add_argument('--' + name, required=True)
    args = parser.parse_args()
    try:
        result = run(args.manifest, args.manifest_sha256, args.owner_approval_sha256, args.review_sha256)
    except Exception:
        result = {'status': 'FAILED', 'code': 'EXECUTION_GATE_OR_LAYOUT_REFUSED', 'history_read_authorized': False}
    print(json.dumps(result))
    sys.exit(0 if result['status'] == 'NATIVE_JOB_COMPLETED_REVIEW_REQUIRED' else 2)
