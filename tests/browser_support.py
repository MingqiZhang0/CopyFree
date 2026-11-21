"""Shared Chromium selection and isolated outputs for browser fixtures."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory

output = os.environ.get('COPYFREE_TEST_ARTIFACTS')
temporary = TemporaryDirectory(prefix='copyfree-fixture-') if not output else None
artifacts = Path(output or temporary.name)


def launch_chromium(playwright):
    executable = os.environ.get('COPYFREE_CHROMIUM')
    return playwright.chromium.launch(headless=True, executable_path=executable)
