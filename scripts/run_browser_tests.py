"""Run the unchanged v1.10 Playwright fixtures in their required order.

P0 TODO: make every browser fixture portable and remove /tmp artifact coupling.
"""
from pathlib import Path
import importlib.util
import subprocess
import sys

root = Path(__file__).resolve().parent.parent
order = [
    'browser_dom.py',
    'browser_clipping.py',
    'browser_typography.py',
    'browser_popup.py',
    'browser_deep_structure.py',
    'browser_reader_pagination.py',
    'browser_titlepage_structure.py',
    'epub_integrity.py',
]
missing = [pkg for pkg in ('playwright', 'lxml') if importlib.util.find_spec(pkg) is None]
if missing:
    sys.exit('Missing Python packages: ' + ', '.join(missing) + '. Run: python3 -m pip install -r requirements-dev.txt')
if not Path('/usr/bin/chromium').exists():
    sys.exit('v1.10 browser fixtures currently require /usr/bin/chromium. Codex P0 must remove this portability limitation.')
for filename in order:
    print(f'\n=== tests/{filename} ===', flush=True)
    result = subprocess.run([sys.executable, str(root / 'tests' / filename)], cwd=root)
    if result.returncode:
        sys.exit(result.returncode)
print(f'\nPASS: {len(order)} ordered browser/EPUB test files', flush=True)
