"""Read-only verify or restore a local compiled artifact package.

The separately pinned index and package prove local bytes, not release authority.
No runtime, platform, database or provider is started or accessed.
"""
from pathlib import Path
import argparse
import hashlib
import json
import zipfile

def sha(data):
    return hashlib.sha256(data).hexdigest()

def canonical(data):
    return sha(json.dumps({k: v for k, v in data.items() if k != 'integrity_sha256'},
                          sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode())

def need(condition, code):
    if not condition:
        raise ValueError(code)

def verify(index, archive, restore=None):
    need(canonical(index) == index['integrity_sha256'], 'INDEX_SELF_HASH')
    need(index['kind'] == 'LOCAL_COMPILED_ARTIFACT' and index['deployment_authorized'] is False,
         'LOCAL_EVIDENCE_BOUNDARY')
    data = Path(archive).read_bytes()
    need(sha(data) == index['archive']['sha256'], 'ARTIFACT_PACKAGE_SHA256')
    expected = index['archive']['files']
    with zipfile.ZipFile(archive) as package:
        names = package.namelist()
        need(len(names) == len(set(names)) and set(names) == set(expected), 'ARTIFACT_PATH_SET')
        for name in names:
            need(not name.startswith('/') and '\\' not in name and ':' not in name and
                 all(part not in ['', '.', '..'] for part in name.split('/')), 'ARTIFACT_UNSAFE_PATH')
            need(sha(package.read(name)) == expected[name], 'ARTIFACT_FILE_SHA256')
        if restore:
            target = Path(restore).resolve()
            need(not target.exists() and 'clinic-aci0354' in target.name, 'TASK_RESTORE_TARGET')
            target.mkdir(parents=True)
            package.extractall(target)
            actual = {p.relative_to(target).as_posix(): sha(p.read_bytes())
                      for p in target.rglob('*') if p.is_file()}
            need(actual == expected, 'RESTORED_FILE_SHA256')
    return {'result': 'PASS', 'restored': bool(restore), 'files': len(expected),
            'archive_sha256': index['archive']['sha256'], 'runtime_started': False,
            'production_database_restored': False, 'deployment_authorized': False}

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--index', required=True)
    parser.add_argument('--index-sha256', required=True)
    parser.add_argument('--archive')
    parser.add_argument('--restore-dir')
    args = parser.parse_args()
    try:
        index_path = Path(args.index)
        raw_index = index_path.read_bytes()
        need(sha(raw_index) == args.index_sha256, 'ARTIFACT_INDEX_SHA256')
        index = json.loads(raw_index.decode('utf-8-sig'))
        result = verify(index, args.archive or index_path.parent / index['archive']['file'], args.restore_dir)
        print(json.dumps(result))
    except (ValueError, KeyError, OSError, zipfile.BadZipFile) as error:
        print(json.dumps({'result': 'FAIL', 'code': str(error)}))
        raise SystemExit(1)
