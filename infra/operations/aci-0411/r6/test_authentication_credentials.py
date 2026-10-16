"""Root-only selection of newly created synthetic declared credential files."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import native_authentication as authentication


class CredentialSelectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if os.geteuid() != 0:
            raise RuntimeError('Run root credential-source tests separately; no root substitute for UID1000 collection')

    def setUp(self):
        temporary = tempfile.TemporaryDirectory();self.addCleanup(temporary.cleanup)
        self.path = Path(temporary.name) / 'synthetic-declared-admin.env'
        self.path.write_text('OTHER=never-selected\nPROD_ERPNEXT_ADMIN_PASSWORD="SYNTHETIC-$(never-execute)"\n')
        self.path.chmod(0o600)
        self.addCleanup(patch.stopall)
        patch.object(authentication, 'DECLARED_PASSWORD', self.path).start()

    def test_only_declared_key_selected_without_shell_evaluation_or_file_mutation(self):
        before=self.path.stat()
        self.assertEqual(authentication.read_declared_password(), 'SYNTHETIC-$(never-execute)')
        self.assertEqual(self.path.stat().st_mtime_ns,before.st_mtime_ns)

    def test_duplicate_declared_field_refused(self):
        with self.path.open('a')as f:f.write('PROD_ERPNEXT_ADMIN_PASSWORD=duplicate\n')
        with self.assertRaises(ValueError):authentication.read_declared_password()

    def test_missing_or_empty_field_refused_without_fallback(self):
        for text in ['OTHER=do-not-select\n','PROD_ERPNEXT_ADMIN_PASSWORD=\n']:
            self.path.write_text(text)
            with self.assertRaises(ValueError):authentication.read_declared_password()

    def test_malformed_quoting_and_oversized_password_refused(self):
        for value in ['"unterminated', 'x'*513]:
            self.path.write_text('PROD_ERPNEXT_ADMIN_PASSWORD='+value+'\n')
            with self.assertRaises(ValueError):authentication.read_declared_password()

    def test_symlink_refused(self):
        link=self.path.with_name('link.env');link.symlink_to(self.path)
        with patch.object(authentication,'DECLARED_PASSWORD',link):
            with self.assertRaises(ValueError):authentication.read_declared_password()

    def test_hardlink_refused(self):
        os.link(self.path,self.path.with_name('link.env'))
        with self.assertRaises(ValueError):authentication.read_declared_password()

    def test_shared_mode_refused(self):
        self.path.chmod(0o640)
        with self.assertRaises(ValueError):authentication.read_declared_password()

    def test_missing_path_no_search(self):
        self.path.unlink()
        with self.assertRaises(FileNotFoundError):authentication.read_declared_password()

    def test_file_size_limit(self):
        self.path.write_text('x'*8193)
        with self.assertRaises(ValueError):authentication.read_declared_password()

    def test_fifo_refused_without_blocking(self):
        self.path.unlink();os.mkfifo(self.path,0o600)
        with self.assertRaises(ValueError):authentication.read_declared_password()

    def test_nonroot_owner_refused(self):
        os.chown(self.path,1000,1000)
        with self.assertRaises(ValueError):authentication.read_declared_password()


if __name__=='__main__':unittest.main()
