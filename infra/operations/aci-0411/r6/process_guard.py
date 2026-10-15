"""Independent native-process watchdog; no SQL, Docker or ERP service action."""
import json
import os
from pathlib import Path
import signal
import sys
import time

def bind_parent_death(expected_parent):
    """Linux kernel closes the Popen-to-watchdog gap, including exec failure."""
    import ctypes
    if ctypes.CDLL(None, use_errno=True).prctl(1, signal.SIGKILL, 0, 0, 0) != 0 or os.getppid() != expected_parent:
        os._exit(125)

def identity(pid):
    try:
        return f'{pid}-' + Path(f'/proc/{pid}/stat').read_text().rsplit(')', 1)[1].split()[19]
    except (FileNotFoundError, ProcessLookupError):
        return None

def guard(pid, native_identity, parent, parent_identity, deadline, out):
    reason = 'NATIVE_EXITED'
    while identity(pid) == native_identity:
        if identity(parent) != parent_identity or time.monotonic_ns() >= deadline:
            reason = 'PARENT_EXITED' if identity(parent) != parent_identity else 'DEADLINE'
            try:
                if os.getpgid(pid) != pid:
                    raise ValueError('NATIVE_GROUP_ID_CHANGED')
                os.killpg(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            break
        time.sleep(.02)
    auth = Path(out).parent / 'native-client.cnf'
    try:
        info = auth.lstat()
        if not auth.is_symlink() and info.st_uid == os.geteuid() and not info.st_mode & 0o077:
            auth.unlink()
    except FileNotFoundError:
        pass
    fd = os.open(out, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as f:
        json.dump({'reason': reason, 'native_identity': native_identity, 'parent_identity': parent_identity}, f)

if __name__ == '__main__':
    guard(int(sys.argv[1]), sys.argv[2], int(sys.argv[3]), sys.argv[4], int(sys.argv[5]), sys.argv[6])
