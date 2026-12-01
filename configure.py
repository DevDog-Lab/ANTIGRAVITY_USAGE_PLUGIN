"""Apply or revert only the existing Antigravity Status Line command."""
import argparse
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import stat
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('action', choices=('preview', 'install', 'restore'))
args = parser.parse_args()
settings = Path.home() / '.gemini/antigravity-cli/settings.json'
backup = settings.parent / 'antigravity-usage-command-backup.json'
try:
    settings = settings.resolve(strict=True)
    original = settings.read_bytes()
    document = original.decode('utf-8')
    command = json.loads(document)['statusLine']['command']
    if not isinstance(command, str) or not command.strip():
        raise ValueError('既存の Status Line コマンドが必要です')
    if args.action == 'restore':
        record = json.loads(backup.read_text())
        if command != record['installed']:
            raise ValueError('設定が導入時から変更されています。手動で確認してください')
        replacement = record['original']
    else:
        if backup.exists():
            raise ValueError('既存のバックアップがあります')
        node = shutil.which('node')
        if not node:
            raise ValueError('Node.js が見つかりません')
        receiver = Path(__file__).resolve().with_name('receive.mjs')
        replacement = shlex.join([node, str(receiver), command])
    matches = [
        match for match in re.finditer(r'"command"\s*:\s*("(?:\\.|[^"\\])*")', document)
        if json.loads(match[1]) == command
    ]
    if len(matches) != 1:
        raise ValueError('対象の command が一意に特定できません')
    start, end = matches[0].span(1)
    updated = document[:start] + json.dumps(replacement, ensure_ascii=False) + document[end:]
    expected = json.loads(document)
    expected['statusLine']['command'] = replacement
    if json.loads(updated) != expected:
        raise ValueError('Status Line 以外への変更を検出しました')
    if args.action == 'preview':
        print('差分確認済み。statusLine.command のみ変更します。')
    else:
        if args.action == 'install':
            fd = os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, 'w') as stream:
                json.dump({'original': command, 'installed': replacement}, stream)
        fd, temporary = tempfile.mkstemp(dir=settings.parent)
        try:
            with os.fdopen(fd, 'w', encoding='utf-8', newline='') as stream:
                os.fchmod(stream.fileno(), stat.S_IMODE(settings.stat().st_mode))
                stream.write(updated)
            if settings.read_bytes() != original:
                raise ValueError('設定が同時に更新されました')
            os.replace(temporary, settings)
        finally:
            Path(temporary).unlink(missing_ok=True)
        if args.action == 'restore':
            backup.unlink()
        print('statusLine.command を更新しました。')
except (OSError, ValueError, KeyError, TypeError) as error:
    raise SystemExit(f'設定を処理できませんでした ({type(error).__name__})') from None
