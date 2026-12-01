"""Run the interactive quota refresh and publish a fresh Status Line snapshot."""
import contextlib
import fcntl
import json
import os
from pathlib import Path
import pty
import re
import select
import shutil
import signal
import struct
import tempfile
import termios
import time

STORE = Path.home() / '.local/share/antigravity-usage'
ROOT = Path(__file__).resolve().parent
ANSI = re.compile(rb'\x1b\[[0-?]*[ -/]*[@-~]')


class RefreshError(Exception):
    pass


@contextlib.contextmanager
def terminal(agy, run_directory):
    pid, fd = pty.fork()
    if pid == 0:
        try:
            os.chdir(ROOT)
            os.execve(agy, [agy], {
                **os.environ,
                'TERM': 'xterm-256color',
                'ANTIGRAVITY_USAGE_REFRESH_DIRECTORY': str(run_directory),
            })
        finally:
            os._exit(127)
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
        yield fd
    finally:
        # This process group contains only the CLI session opened by this refresh.
        with contextlib.suppress(ProcessLookupError):
            os.killpg(pid, signal.SIGKILL)
        os.close(fd)
        os.waitpid(pid, 0)


def wait_for(fd, expected, deadline):
    data = b''
    while time.monotonic() < deadline:
        if not select.select([fd], [], [], 0.15)[0]:
            continue
        chunk = os.read(fd, 65536)
        if not chunk:
            break
        data = (data + chunk)[-65536:]
        screen = ANSI.sub(b'', data)
        if b'Do you trust the contents' in screen:
            raise RefreshError('trust')
        if expected.search(screen):
            return
    raise RefreshError('timeout')


def refresh():
    agy = shutil.which('agy') or str(Path.home() / '.local/bin/agy')
    if not os.access(agy, os.X_OK):
        raise RefreshError('agy')
    STORE.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.TemporaryDirectory(prefix='.refresh-', dir=STORE) as location:
        folder = Path(location)
        snapshot = folder / 'quota.json'
        with terminal(agy, folder) as fd:
            deadline = time.monotonic() + 15
            wait_for(fd, re.compile(rb'idle \(shift\+tab to cycle\)'), deadline)
            os.write(fd, b'/usage')
            wait_for(fd, re.compile(rb'>\s*/usage\s+View model quota usage'), deadline)
            os.write(fd, b'\r')
            wait_for(fd, re.compile(rb'(?:Weekly|Five Hour) Limit Remaining'), deadline)
        # A new TUI emits the refreshed quota at startup even when the first
        # session leaves its Status Line on the previous snapshot.
        snapshot.unlink(missing_ok=True)
        with terminal(agy, folder) as fd:
            deadline = time.monotonic() + 12
            while time.monotonic() < deadline:
                if select.select([fd], [], [], 0.15)[0]:
                    if not os.read(fd, 65536):
                        break
                try:
                    value = json.loads(snapshot.read_text())
                except FileNotFoundError:
                    continue
                if value.get('buckets'):
                    os.replace(snapshot, STORE / snapshot.name)
                    return
        raise RefreshError('snapshot')


def cancel(_signum, _frame):
    raise RefreshError('cancelled')


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, cancel)
    try:
        refresh()
    except RefreshError as error:
        raise SystemExit(str(error)) from None
    except (OSError, ValueError):
        raise SystemExit('local') from None
