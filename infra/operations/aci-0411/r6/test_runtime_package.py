"""Cold-start the actual runtime file set, without ERP or private inputs."""
import ast
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SOURCE = Path(os.environ.get('ACI0411_PACKAGE_TEST_SOURCE', Path(__file__).resolve().parent.parent))


def runtime_paths():
    tree = ast.parse((SOURCE / 'r6/permission_execution.py').read_text(encoding='utf-8'))
    node = next(n for n in tree.body if isinstance(n, ast.Assign)
                and any(isinstance(t, ast.Name) and t.id == 'SOURCE_PATHS' for t in n.targets))
    return (*ast.literal_eval(node.value), 'r6/native_authentication.py', 'r6/authenticated_observation.py')


class RuntimePackageTests(unittest.TestCase):
    def test_operator_and_collector_pin_the_same_runtime_files(self):
        tree = ast.parse((SOURCE / 'r6/operator_host.py').read_text(encoding='utf-8'))
        node = next(n for n in tree.body if isinstance(n, ast.Assign)
                    and any(isinstance(t, ast.Name) and t.id == 'RUNTIME_FILES' for t in n.targets))
        self.assertEqual(set(ast.literal_eval(node.value)), set(runtime_paths()))

    def package(self, omit=None):
        # Retain the small test fixture for audit; never copy a whole repository.
        root = Path(tempfile.mkdtemp(prefix='aci0411-package-'))
        for name in runtime_paths():
            if name == omit:
                continue
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((SOURCE / name).read_bytes())
        return root

    def probe(self, root, poison=False):
        code = '''import hashlib,json,sys,types
from pathlib import Path
root=Path(sys.argv[1]);sys.path.insert(0,str(root/'r6'))
if sys.argv[2]=='poison':
 for name in ('job_contract','archive_projection'):
  module=types.ModuleType(name);module.__file__='SYNTHETIC_LEGACY_MODULE';sys.modules[name]=module
import authenticated_observation as auth
import permission_execution as execution
import permission_projection as projection
import r6.job_contract as contract
import r6.archive_projection as archive
assert execution.canonical is contract.canonical
assert projection.project_archive is archive.project_archive
assert contract.PROOF_BOUNDARY['global_read_lock'] is False
names=('r6.job_contract','r6.archive_projection','permission_projection','permission_execution')
print(json.dumps({name:{'file':str(Path(sys.modules[name].__file__).resolve().relative_to(root.resolve())),
 'sha256':hashlib.sha256(Path(sys.modules[name].__file__).read_bytes()).hexdigest()} for name in names}))
'''
        return subprocess.run([sys.executable, '-I', '-B', '-c', code, str(root),
                               'poison' if poison else 'clean'], capture_output=True, timeout=20)

    def test_exact_package_and_full_tree_load_same_r6_bytes(self):
        packaged = self.probe(self.package())
        complete = self.probe(SOURCE)
        self.assertEqual(packaged.returncode, 0, packaged.stderr.decode())
        self.assertEqual(complete.returncode, 0, complete.stderr.decode())
        self.assertEqual(json.loads(packaged.stdout), json.loads(complete.stdout))

    def test_legacy_module_cache_cannot_select_r5_contract_or_projection(self):
        result = self.probe(self.package(), poison=True)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        paths = json.loads(result.stdout)
        self.assertEqual(paths['r6.job_contract']['file'].replace('\\', '/'), 'r6/job_contract.py')
        self.assertEqual(paths['r6.archive_projection']['file'].replace('\\', '/'), 'r6/archive_projection.py')

    def test_cli_help_cold_starts_without_credentials_or_network(self):
        root = self.package()
        result = subprocess.run([sys.executable, '-I', '-B',
                                 str(root / 'r6/authenticated_observation.py'), '--help'],
                                capture_output=True, timeout=20)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        self.assertIn(b'--manifest', result.stdout)
        self.assertEqual(result.stderr, b'')

    def test_missing_r6_contract_is_rejected_at_import(self):
        result = self.probe(self.package(omit='r6/job_contract.py'))
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, b'')


if __name__ == '__main__':
    unittest.main(verbosity=2)
