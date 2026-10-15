"""Host-side, one-shot native-job launcher; no database or compose command.

Installs only a private CLI bundle in the existing container's /tmp layer.
No daemon injection, worker reload, persistent app path edit or ERP HTTP call.
"""
import argparse
import base64
import hashlib
import json
import os
import hmac
import secrets
import stat
from pathlib import Path
import re
import subprocess
import time
import textwrap
from job_contract import canonical, digest, private_read, source_hash, write_new, strict_json, validate_plan, LIMIT

BACKEND = 'clinic-os-production-operations-erpnext-backend-1'
PROJECT = 'clinic-os-production-operations'

def retain_hash(path, normalize_mode=False):
    """Never follow a container-controlled symlink as host root, even to chmod."""
    meta = path.lstat()
    if not stat.S_ISREG(meta.st_mode) or meta.st_nlink != 1:
        raise ValueError('REGULAR_SINGLE_LINK_ARTIFACT_REQUIRED')
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        opened = os.fstat(stream.fileno())
        if ((opened.st_ino, opened.st_dev) != (meta.st_ino, meta.st_dev) or not stat.S_ISREG(opened.st_mode)
                or opened.st_nlink != 1 or opened.st_uid != os.geteuid() or opened.st_size > LIMIT):
            raise ValueError('HOST_ARTIFACT_LAYOUT_INVALID')
        if normalize_mode:
            os.fchmod(stream.fileno(), 0o600)
            os.fsync(stream.fileno())
        elif opened.st_mode & 0o077:
            raise ValueError('PRIVATE_HOST_ARTIFACT_REQUIRED')
        result = hashlib.file_digest(stream, 'sha256').hexdigest()
        after = os.fstat(stream.fileno())
        if (opened.st_size, opened.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
            raise ValueError('HOST_ARTIFACT_CHANGED')
    return result

def service_state():
    ids = subprocess.check_output(['docker', 'ps', '-aq', '--filter', 'label=com.docker.compose.project=' + PROJECT]).decode().split()
    if len(ids) != 10:
        raise ValueError('TEN_EXISTING_SERVICES_REQUIRED')
    rows = json.loads(subprocess.check_output(['docker', 'inspect', *ids]))
    return {x['Name'].lstrip('/'): {'ID': x['Id'], 'image': x['Image'], 'started': x['State']['StartedAt'],
             'restarts': x['RestartCount'], 'state': x['State']['Status'], 'health': x['State'].get('Health', {}).get('Status')} for x in rows}

def launch(plan_file, expected_plan_hash, owner_hash, review_hash):
    raw = private_read(plan_file, 8 * 1048576)
    if hashlib.sha256(raw).hexdigest() != expected_plan_hash:
        raise ValueError('PINNED_LAUNCH_PLAN_REQUIRED')
    plan = strict_json(raw)
    validate_plan(plan, owner_hash, review_hash)
    if (plan.get('kind') != 'ACI0411_R5_REVIEWED_NATIVE_JOB_PLAN' or not re.fullmatch(r'[a-f0-9]{40}', plan['source_sha'])
            or not re.fullmatch(r'aci0411_r5_[a-f0-9]{24}', plan['run_id'])
            or plan['inputs']['owner-approval.json']['sha256'] != owner_hash
            or plan['inputs']['independent-review.md']['sha256'] != review_hash):
        raise ValueError('EXACT_NATIVE_JOB_PLAN_AND_APPROVAL_REQUIRED')
    if os.geteuid() != 0:
        raise ValueError('EXISTING_ROOT_OPERATOR_CONTEXT_REQUIRED')
    before = service_state()
    projected = {n: {'ID': v['ID'], 'ImageID': v['image'], 'StartedAt': v['started'], 'RestartCount': v['restarts']} for n, v in before.items()}
    if (projected != plan['expected_services'] or before[BACKEND]['health'] != 'healthy'
            or before[BACKEND]['image'] != plan['expected_image']):
        raise ValueError('R4_RUNTIME_DRIFT')
    host_root = Path('/var/lib/clinic-os/aci0411') / ('r5-' + plan['run_id'])
    if host_root.resolve() != host_root or host_root.exists():
        raise ValueError('NEW_HOST_AUDIT_ROOT_REQUIRED')
    host_root.mkdir(mode=0o700)
    write_new(host_root / 'launch-plan.json', raw)
    bundle = '/tmp/aci0411-r5-source-' + plan['source_sha']
    run = '/tmp/aci0411-r5-job-' + plan['run_id']
    # Only the reviewed source map and four named inputs are staged. No vendor
    # file is copied; the extra r2/ and worker_snapshot.py are first-party code.
    native_exit, observation, failure = None, None, None
    try:
        native_exit, observation = execute_job(plan, bundle, run, host_root, before)
    except Exception as error:
        failure = 'NATIVE_EXECUTION_OR_WITNESS_FAILED'
        # Allow the independent guard its full bound even when a Docker client
        # was interrupted before returning. No backup is retried.
        time.sleep(31)
    native_postcheck = None
    try:
        native_postcheck = confirm_native_exit(run, plan['layout']['native_binary_sha256'])
    except Exception:
        failure = 'NATIVE_TERMINATION_UNCONFIRMED'
    # No client option/credential file is retained or copied out. Whole raw SQL
    # stays on this operations host, never returned over the caller's stdout.
    copied = []
    for name in ['manifest.json', 'audit.jsonl', 'native.stderr', 'guard.json', 'host-witness-ack.json', 'archive.sql.gz',
                 'archive.partial.sql.gz', 'snapshot.json', 'reconciliation.json']:
        destination = host_root / name
        try:
            result = subprocess.run(['docker', 'cp', BACKEND + ':' + run + '/' + name, str(destination)], capture_output=True, timeout=15)
            if result.returncode == 0:
                copied.append({'name': name, 'sha256': retain_hash(destination, normalize_mode=True)})
        except Exception:
            failure = 'PRIVATE_ARTIFACT_COPY_FAILED'
    try:
        after = service_state()
    except Exception:
        after = None
        failure = 'SERVICE_POSTCHECK_FAILED'
    record = {'kind': 'NATIVE_JOB_HOST_EXECUTION_WITNESS', 'source_sha': plan['source_sha'],
              'plan_sha256': expected_plan_hash, 'owner_approval_sha256': owner_hash, 'review_sha256': review_hash,
              'before': before, 'after': after, 'all_ten_services_unchanged': before == after,
              'native_termination_postcheck': native_postcheck, 'failure': failure,
              'native_job_exit': native_exit, 'private_artifacts': copied, 'live_root_native_witness_observed': observation is not None,
              'raw_archive_exported_to_workstation': False, 'history_read_authorized': False}
    write_new(host_root / 'host-witness.json', canonical(record) + b'\n')
    required = {'manifest.json', 'audit.jsonl', 'native.stderr', 'guard.json', 'host-witness-ack.json', 'archive.sql.gz', 'snapshot.json', 'reconciliation.json'}
    retained = {v['name'] for v in copied}
    ack_matches = (host_root / 'host-witness-ack.json').exists() and (host_root / 'host-native-process-witness.json').exists() and (host_root / 'host-witness-ack.json').read_bytes() == (host_root / 'host-native-process-witness.json').read_bytes()
    if (failure or before != after or native_exit != 0 or observation is None or not required <= retained
            or not ack_matches or native_postcheck != {'native_processes_remaining': 0}):
        raise ValueError('NATIVE_JOB_OR_RECONCILIATION_OR_RUNTIME_CHECK_FAILED')
    verify_host(host_root)
    return {'state': 'NATIVE_JOB_AND_VALUE_RECONCILIATION_COMPLETED_REVIEW_REQUIRED',
            'all_ten_services_unchanged': True, 'private_artifacts': copied,
            'history_read_authorized': False, 'whole411_closed': False}

def confirm_native_exit(run, binary_hash):
    # Host-root controls this fixed script, using the native UID for /proc
    # access without adding CAP_SYS_PTRACE. Never signal an unrelated PID.
    code = """from pathlib import Path
import hashlib,json,os
target=TARGET;expected=EXPECTED
remaining=0
for proc in Path('/proc').iterdir():
 if not proc.name.isdigit():continue
 try:
  args=proc.joinpath('cmdline').read_bytes().split(b'\\0')[:-1]
  if target.encode() not in args:continue
  if hashlib.sha256(proc.joinpath('exe').read_bytes()).hexdigest()!=expected:raise ValueError('EXE_CHANGED')
  remaining+=1
 except (FileNotFoundError,ProcessLookupError):pass
print(json.dumps({'native_processes_remaining':remaining}))
""".replace('TARGET', repr('--defaults-file=' + run + '/native-client.cnf')).replace('EXPECTED', repr(binary_hash))
    result = subprocess.run(['docker', 'exec', '-u', '1000', '-i', BACKEND, 'python', '-B', '-'], input=code.encode(), capture_output=True, timeout=10)
    if result.returncode:
        raise ValueError('NATIVE_TERMINATION_POSTCHECK_FAILED')
    return strict_json(result.stdout)

def execute_job(plan, bundle, run, host_root, before):
    stage = '''from pathlib import Path
import base64,hashlib,json,os,sys
p=PLAN;root=Path(BUNDLE)
assert root.resolve()==root and not root.exists()
assert os.geteuid()==0
root.mkdir(mode=0o755);(root/'r5').mkdir();(root/'r2').mkdir()
for relative,row in p['bundle_files'].items():
 assert relative=='worker_snapshot.py' or (relative.startswith(('r5/','r2/')) and relative.count('/')==1 and relative.endswith('.py'))
 assert '..'not in relative and '\\\\'not in relative
 path=root/relative;data=base64.b64decode(row['base64'],validate=True)
 assert hashlib.sha256(data).hexdigest()==row['sha256']
 fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o444)
 with os.fdopen(fd,'wb')as f:f.write(data)
(root/'r5').chmod(0o555);(root/'r2').chmod(0o555);root.chmod(0o555)
os.setgid(p['layout']['gid']);os.setuid(p['layout']['uid'])
sys.path.insert(0,str(root/'r5'))
from prepare_job import make_manifest
result=make_manifest(p,RUN)
print(json.dumps(result))
'''.replace('PLAN', repr(plan)).replace('BUNDLE', repr(bundle)).replace('RUN', repr(run))
    compile(stage, '<fixed-native-job-stage>', 'exec')
    staged = subprocess.run(['docker', 'exec', '-u', '0', '-i', BACKEND, 'python', '-B', '-'], input=stage.encode(),
                            capture_output=True, timeout=20)
    write_new(host_root / 'stage.stderr', staged.stderr)
    if staged.returncode:
        raise ValueError('NATIVE_JOB_STAGE_OR_OWNER_GATE_REFUSED')
    prepared = json.loads(staged.stdout)
    execute = '''import sys,json
sys.path.insert(0,BUNDLE+'/r5')
from native_job import run
from job_contract import canonical,write_new
from pathlib import Path
p=PREPARED
result=run(p['manifest_path'],p['manifest_sha256'],p['owner_approval_sha256'],p['review_sha256'])
if result['status']=='NATIVE_JOB_COMPLETED_REVIEW_REQUIRED':
 from reconcile import reconcile
 try:
  reconciliation=reconcile(p['manifest_path'],p['manifest_sha256'])
  write_new(Path(p['manifest_path']).parent/'reconciliation.json',canonical(reconciliation)+b'\\n')
  result['reconciliation']='PRIOR_R4_VALUE_EQUIVALENCE_VERIFIED'
 except Exception:
  result['reconciliation']='FAILED_NEEDS_REVIEW'
print(json.dumps(result))
sys.exit(0 if result['status']=='NATIVE_JOB_COMPLETED_REVIEW_REQUIRED' and result.get('reconciliation')=='PRIOR_R4_VALUE_EQUIVALENCE_VERIFIED' else 2)
'''.replace('BUNDLE', repr(bundle)).replace('PREPARED', repr(prepared))
    compile(execute, '<fixed-native-job-execute>', 'exec')
    witness_key = secrets.token_bytes(32)
    write_new(host_root / 'host-witness-key.hex', witness_key.hex().encode())
    outfd = os.open(host_root / 'execute.stdout', os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    errfd = os.open(host_root / 'execute.stderr', os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    observation = None
    with os.fdopen(outfd, 'wb') as stdout, os.fdopen(errfd, 'wb') as stderr:
        child = subprocess.Popen(['docker', 'exec', '-i', BACKEND, 'python', '-B', '-'], stdin=subprocess.PIPE, stdout=stdout, stderr=stderr)
        try:
            child.stdin.write(execute.encode()); child.stdin.close()
            deadline = time.monotonic() + 70
            while child.poll() is None and time.monotonic() < deadline:
                if observation is None:
                    probe = '''
    from pathlib import Path
    import json,hashlib,os,time
    run=Path(RUN)
    audit=run/'audit.jsonl'
    if not audit.exists():print('{"state":"WAIT"}');raise SystemExit(0)
    rows=[json.loads(v)for v in audit.read_bytes().splitlines()]
    if len(rows)<3:print('{"state":"WAIT"}');raise SystemExit(0)
    n=rows[2]['data'];pid=int(n['identity'].split('-')[0])
    try:
     stat=Path('/proc/'+str(pid)+'/stat').read_text().rsplit(')',1)[1].split()[19]
     argv=[v.decode()for v in Path('/proc/'+str(pid)+'/cmdline').read_bytes().split(b'\\0')[:-1]]
     exe=hashlib.sha256(Path('/proc/'+str(pid)+'/exe').read_bytes()).hexdigest()
    except FileNotFoundError:print('{"state":"NATIVE_GONE"}');raise SystemExit(0)
    canonical=lambda v:json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False).encode()
    assert str(pid)+'-'+stat==n['identity'] and exe==EXPECTED_EXE and argv==n['effective_argv']
    mraw=(run/'manifest.json').read_bytes();m=json.loads(mraw)
    print(json.dumps({'state':'LIVE_NATIVE_OBSERVED','run_id':m['run_id'],'manifest_sha256':hashlib.sha256(mraw).hexdigest(),'native_identity':n['identity'],'native_exe_sha256':exe,'native_argv_sha256':hashlib.sha256(canonical(argv)).hexdigest(),'observed_at_epoch':time.time()}))
    '''.replace('RUN', repr(run)).replace('EXPECTED_EXE', repr(plan['layout']['native_binary_sha256']))
                    probe = textwrap.dedent(probe).lstrip()
                    compile(probe, '<fixed-live-root-probe>', 'exec')
                    checked = subprocess.run(['docker', 'exec', '-u', '1000', '-i', BACKEND, 'python', '-B', '-'], input=probe.encode(), capture_output=True, timeout=5)
                    if checked.returncode == 0:
                        value = json.loads(checked.stdout)
                        if value['state'] == 'LIVE_NATIVE_OBSERVED':
                            value.update(container_ID=before[BACKEND]['ID'], image_ID=before[BACKEND]['image'])
                            observation = {'observation': value, 'host_hmac_sha256': hmac.new(witness_key, canonical(value), hashlib.sha256).hexdigest()}
                            write_new(host_root / 'host-native-process-witness.json', canonical(observation) + b'\n')
                            ack = 'import os,base64\np=' + repr(run + '/host-witness-ack.json') + '\nfd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o444)\nwith os.fdopen(fd,"wb")as f:f.write(base64.b64decode(' + repr(base64.b64encode(canonical(observation) + b'\n').decode()) + '))\n'
                            confirmed = subprocess.run(['docker', 'exec', '-u', '0', '-i', BACKEND, 'python', '-B', '-'], input=ack.encode(), capture_output=True, timeout=5)
                            if confirmed.returncode:
                                raise ValueError('ROOT_NATIVE_WITNESS_ACK_FAILED')
                time.sleep(.02)
            if child.poll() is None:
                child.kill()
            native_exit = child.wait(timeout=5)
        finally:
            if child.poll() is None:
                child.kill()
            child.wait(timeout=5)

    return native_exit, observation

def verify_host(host_root):
    """Offline replay of host-only signature and retained artifact hashes."""
    root = Path(host_root)
    info = root.stat()
    if root.resolve() != root or info.st_uid != 0 or info.st_mode & 0o077:
        raise ValueError('PRIVATE_ROOT_HOST_AUDIT_REQUIRED')
    record = strict_json(private_read(root / 'host-witness.json'))
    plan_raw = private_read(root / 'launch-plan.json', 8 * 1048576)
    plan = strict_json(plan_raw)
    key = bytes.fromhex(private_read(root / 'host-witness-key.hex').decode())
    witness_raw = private_read(root / 'host-native-process-witness.json')
    witness = strict_json(witness_raw); observed = witness['observation']
    signature = hmac.new(key, canonical(observed), hashlib.sha256).hexdigest()
    if (len(key) != 32 or not hmac.compare_digest(signature, witness['host_hmac_sha256'])
            or record['plan_sha256'] != hashlib.sha256(plan_raw).hexdigest()
            or record['source_sha'] != plan['source_sha'] or observed['run_id'] != plan['run_id']
            or record['owner_approval_sha256'] != plan['inputs']['owner-approval.json']['sha256']
            or record['review_sha256'] != plan['inputs']['independent-review.md']['sha256']
            or observed['native_exe_sha256'] != plan['layout']['native_binary_sha256']
            or observed['container_ID'] != record['before'][BACKEND]['ID']
            or observed['image_ID'] != record['before'][BACKEND]['image']
            or record.get('failure') is not None or record['native_job_exit'] != 0
            or record['before'] != record['after'] or not record['all_ten_services_unchanged']
            or record['native_termination_postcheck'] != {'native_processes_remaining': 0}
            or private_read(root / 'host-witness-ack.json') != witness_raw
            or observed['manifest_sha256'] != source_hash(root / 'manifest.json')):
        raise ValueError('HOST_SIGNATURE_OR_EXECUTION_BINDING_INVALID')
    for artifact in record['private_artifacts']:
        if artifact['name'] not in {'manifest.json', 'audit.jsonl', 'native.stderr', 'guard.json', 'host-witness-ack.json',
                                   'archive.sql.gz', 'archive.partial.sql.gz', 'snapshot.json', 'reconciliation.json'}:
            raise ValueError('CLOSED_HOST_ARTIFACT_SET_REQUIRED')
        if retain_hash(root / artifact['name']) != artifact['sha256']:
            raise ValueError('HOST_PRIVATE_ARTIFACT_CHANGED')
    names = [v['name'] for v in record['private_artifacts']]
    if (len(names) != len(set(names)) or not {'manifest.json', 'audit.jsonl', 'native.stderr', 'guard.json',
            'host-witness-ack.json', 'archive.sql.gz', 'snapshot.json', 'reconciliation.json'} <= set(names)):
        raise ValueError('COMPLETE_HOST_ARTIFACT_SET_REQUIRED')
    return {'host_signature_and_artifact_bindings_verified': True, 'history_read_authorized': False, 'whole411_closed': False}

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for key in ['plan', 'plan-sha256', 'owner-approval-sha256', 'review-sha256']:
        parser.add_argument('--' + key, required=True)
    args = parser.parse_args()
    try:
        result = launch(args.plan, args.plan_sha256, args.owner_approval_sha256, args.review_sha256)
    except Exception:
        result = {'state': 'FAILED_CLOSED_PRIVATE_EVIDENCE_RETAINED', 'history_read_authorized': False}
    print(json.dumps(result))
    sys.exit(0 if result['state'] == 'NATIVE_JOB_AND_VALUE_RECONCILIATION_COMPLETED_REVIEW_REQUIRED' else 2)
