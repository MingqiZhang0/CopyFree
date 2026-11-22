"""Build a runtime-only unpacked-extension ZIP from an explicit Git commit."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = (
    'manifest.json', 'popup.html', 'popup.css', 'popup.js', 'capture-structure.js',
    'extract.js', 'session-store.js', 'session-backup.js', 'evidence-codec.js',
    'stitch.js', 'rebuild.js', 'epub.js', 'icons/icon16.png', 'icons/icon32.png',
    'icons/icon48.png', 'icons/icon128.png',
)


def git(*args):
    return subprocess.check_output(['git', '-c', f'safe.directory={ROOT.as_posix()}', *args], cwd=ROOT)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('commit')
    parser.add_argument('directory', type=Path)
    args = parser.parse_args()
    sha = git('rev-parse', '--verify', f'{args.commit}^{{commit}}').decode().strip()
    manifest = json.loads(git('show', f'{sha}:manifest.json'))
    assert manifest['manifest_version'] == 3
    assert not set(manifest) & {'host_permissions', 'optional_host_permissions', 'background', 'content_scripts'}
    assert set(manifest['permissions']) == {'activeTab', 'scripting', 'clipboardWrite', 'storage'}
    args.directory.mkdir(parents=True, exist_ok=True)
    archive = args.directory / f"CopyFree-{manifest['version']}-{sha[:12]}.zip"
    archive.write_bytes(git('archive', '--format=zip', sha, '--', *RUNTIME))
    with ZipFile(archive) as packaged:
        assert packaged.testzip() is None and packaged.comment.decode() == sha
        assert {item.filename for item in packaged.infolist() if not item.is_dir()} == set(RUNTIME)
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    archive.with_suffix('.sha256').write_text(f'{digest}  {archive.name}\n', encoding='ascii')
    print(archive.resolve())
    print('SHA256', digest)
