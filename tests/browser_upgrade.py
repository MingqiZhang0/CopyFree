"""Verify unpacked upgrade and rollback at a constant path in isolated Chrome or Edge."""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

import browser_installed as ui
import browser_public_acceptance as p3

URL = 'https://copyfree-upgrade.test/'

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('executable')
    parser.add_argument('baseline', type=Path)
    parser.add_argument('candidate', type=Path)
    args = parser.parse_args()

    with TemporaryDirectory(prefix='copyfree-upgrade-') as directory, sync_playwright() as playwright:
        root = Path(directory)
        ui.artifacts = root
        package = root / 'extension'
        profile = root / 'profile'
        sessions = []
        versions = []
        identities = []
        for i, path in enumerate((args.baseline, args.candidate, args.baseline)):
            with ZipFile(path) as zip_file:
                # Only generated runtime packages are accepted by this local test.
                for member in zip_file.infolist():
                    assert (package / member.filename).resolve().is_relative_to(package)
                zip_file.extractall(package)
            context, cdp, extension = p3.launch(playwright, profile, args.executable, root, package)
            try:
                context.route(URL, lambda route: route.fulfill(content_type='text/html',
                    body='<main><p>Upgrade fixture with <em>original evidence</em>.</p></main>'))
                reader = context.pages[0]
                reader.goto(URL)
                popup = ui.open_popup(cdp, extension, reader)
                versions.append(popup.evaluate('chrome.runtime.getManifest().version'))
                identities.append(extension)
                popup.count(0 if i == 0 else 1)
                if i == 0:
                    ui.wait_until(reader, lambda: popup.evaluate("!document.querySelector('#record-page').disabled"))
                    popup.click('#record-page')
                    popup.count(1)
                popup.close()
                popup = ui.ActionPopup(cdp, reader, cdp.send('Target.createTarget', {
                    'url': f'chrome-extension://{extension}/popup.html', 'background': True}))
                popup.count(1)
                popup.click('#backup-panel summary')
                backup = ui.download(popup, '#collector-backup', f'version-{i}.json')
                sessions.append(json.loads(backup.read_text(encoding='utf-8'))['session'])
            finally:
                context.close()
        assert versions[0] == versions[2] and versions[0] != versions[1], versions
        assert len(set(identities)) == 1
        assert sessions[0] == sessions[1] == sessions[2]
        print('PASS: clean unpacked install, same-profile upgrade and rollback', versions)
