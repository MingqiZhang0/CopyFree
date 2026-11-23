"""Run Chromium fixtures and validate only EPUBs produced during this run."""
from pathlib import Path
import importlib.util
import os
from tempfile import TemporaryDirectory
import subprocess
import sys

root = Path(__file__).resolve().parent.parent
order = [
    'browser_dom.py',
    'browser_clipping.py',
    'browser_typography.py',
    'browser_popup.py',
    'browser_installed.py',
    'browser_capture_rejection.py',
    'browser_long_session.py',
    'browser_deep_structure.py',
    'browser_complex.py',
    'browser_reader_pagination.py',
    'browser_cross_page_stitch.py',
    'browser_visibility.py',
    'browser_titlepage_structure.py',
    'epub_integrity.py',
]
missing = [pkg for pkg in ('playwright', 'lxml') if importlib.util.find_spec(pkg) is None]
if missing:
    sys.exit('Missing Python packages: ' + ', '.join(missing) + '. Run: python3 -m pip install -r requirements-dev.txt')

with TemporaryDirectory(prefix='copyfree-suite-') as output:
    env = dict(os.environ, COPYFREE_TEST_ARTIFACTS=output, PYTHONUTF8='1')
    for filename in ('epub.test.cjs', 'rebuild.test.cjs', 'structure.test.cjs', 'titlepage.test.cjs', *order):
        print(f'\n=== tests/{filename} ===', flush=True)
        executable = 'node' if filename.endswith('.cjs') else sys.executable
        result = subprocess.run([executable, str(root / 'tests' / filename)], cwd=root, env=env)
        if result.returncode:
            sys.exit(result.returncode)
    jar = os.environ.get('COPYFREE_EPUBCHECK_JAR')
    if jar:
        print('\n=== Official EPUBCheck ===', flush=True)
        books = sorted(Path(output).glob('*.epub'))
        if not Path(jar).is_file() or not books:
            sys.exit('Official EPUBCheck jar or generated EPUBs are missing.')
        results = [subprocess.run(['java', '-jar', jar, str(epub)]).returncode for epub in books]
        if any(results):
            sys.exit('Official EPUBCheck failed on one or more fixtures.')
    else:
        print('Official EPUBCheck: NOT RUN (COPYFREE_EPUBCHECK_JAR is unset).')
print(f'\nPASS: {len(order)} ordered browser/EPUB test files', flush=True)
