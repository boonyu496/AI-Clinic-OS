"""Verify transported local source bytes against a separately bound hash.

Read-only. This checks custody only; it grants no acceptance or release authority.
"""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--bundle', required=True)
parser.add_argument('--sha256', required=True)
args = parser.parse_args()
try:
    data = Path(args.bundle).read_bytes()
    if hashlib.sha256(data).hexdigest() != args.sha256:
        raise ValueError('BUNDLE_SHA256_MISMATCH')
    heads = subprocess.check_output(['git', 'bundle', 'list-heads', args.bundle])
    if not heads.strip():
        raise ValueError('BUNDLE_REFS_MISSING')
    print(json.dumps({'result': 'PASS', 'bundle_sha256': args.sha256,
                      'bytes': len(data), 'refs': len(heads.splitlines())}))
except (ValueError, OSError, subprocess.CalledProcessError) as error:
    print(json.dumps({'result': 'FAIL', 'code': str(error)}))
    raise SystemExit(1)
