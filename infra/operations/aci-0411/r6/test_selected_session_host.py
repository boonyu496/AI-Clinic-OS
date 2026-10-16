"""Root-only POSIX selection checks on newly created synthetic private files."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import selected_session as selected


class HostSelectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if os.geteuid() != 0:
            raise RuntimeError('Run host source selection tests as Linux root, separately from UID1000 collection tests')

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.path = Path(temporary.name) / 'synthetic-original-session.json'
        self.raw = b'{"sid":"SYNTHETIC_EXISTING_SESSION_123456"}'
        self.path.write_bytes(self.raw)
        self.path.chmod(0o600)
        self.addCleanup(patch.stopall)
        patch.object(selected, 'ORIGINAL_SESSION', self.path).start()

    def test_fixed_single_private_root_file_read_only(self):
        before = self.path.stat()
        self.assertEqual(selected.selected_host_session(), self.raw)
        self.assertEqual(self.path.read_bytes(), self.raw)
        self.assertEqual(self.path.stat().st_mtime_ns, before.st_mtime_ns)

    def test_symlink_refused(self):
        link = self.path.with_name('link.json')
        link.symlink_to(self.path)
        with patch.object(selected, 'ORIGINAL_SESSION', link):
            with self.assertRaises(ValueError): selected.selected_host_session()

    def test_hardlink_refused(self):
        os.link(self.path, self.path.with_name('linked.json'))
        with self.assertRaises(ValueError): selected.selected_host_session()

    def test_shared_file_mode_refused(self):
        self.path.chmod(0o640)
        with self.assertRaises(ValueError): selected.selected_host_session()

    def test_missing_file_no_search_or_fallback(self):
        self.path.unlink()
        with self.assertRaises(FileNotFoundError): selected.selected_host_session()

    def test_invalid_envelope_refused(self):
        self.path.write_bytes(b'{"sid":"Guest"}')
        with self.assertRaises(ValueError): selected.selected_host_session()


if __name__ == '__main__': unittest.main()
