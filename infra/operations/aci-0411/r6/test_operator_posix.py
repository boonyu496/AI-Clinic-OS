"""Actual root POSIX private writes using synthetic files only."""
import os
from pathlib import Path
import stat
import tempfile
import unittest
import operator_host as operator


class OperatorPrivateFilesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if os.name != 'posix' or os.geteuid() != 0:
            raise RuntimeError('Real root POSIX fixture required, no skips or simulated permissions')

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix='aci0411-host-posix-'))

    def test_new_private_file_is_single_link_0600_and_cannot_be_overwritten(self):
        path = self.root / 'audit.json'
        operator.write_private(path, b'{"synthetic":true}')
        info = path.lstat()
        self.assertEqual((info.st_uid, stat.S_IMODE(info.st_mode), info.st_nlink), (0, 0o600, 1))
        with self.assertRaises(FileExistsError):
            operator.write_private(path, b'changed')
        self.assertEqual(path.read_bytes(), b'{"synthetic":true}')

    def test_symlink_cannot_replace_or_change_an_existing_target(self):
        target = self.root / 'target'
        target.write_bytes(b'synthetic-original')
        link = self.root / 'audit.json'
        link.symlink_to(target)
        with self.assertRaises(FileExistsError):
            operator.write_private(link, b'changed')
        self.assertTrue(link.is_symlink())
        self.assertEqual(target.read_bytes(), b'synthetic-original')


if __name__ == '__main__':
    unittest.main(verbosity=2)
