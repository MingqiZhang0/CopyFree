# Test matrix and evidence standards

## Environment used for this handoff

- Date: 2026-11-21
- Node.js: 22.16.0
- Python: 3.13.5
- System Chromium: `/usr/bin/chromium` (Playwright)
- Python: Playwright and lxml 6.1.1 available
- Source: original `CopyFree_v110.zip`, copied unchanged before adding handoff files

## Tests independently rerun during handoff

| Test | Status | Primary contract |
| --- | --- | --- |
| `tests/css_compression.test.cjs` | PASS | CSS compression, JSON roundtrip, invalid payload |
| `tests/epub.test.cjs` | PASS | EPUB basics, chapter split, repeated text |
| `tests/popup_flow.test.cjs` | PASS | Record, persist, edit, export, undo |
| `tests/resilience.test.cjs` | PASS | Duplicate/gap warning, failed storage write, v2/v3 compat |
| `tests/stitch.test.cjs` | PASS | Cross-page seam decisions, non-destructive merge |
| `tests/structure.test.cjs` | PASS | Heading/inline/provenance, backup |
| `tests/titlepage.test.cjs` | PASS | Title-page semantics and metadata |
| `tests/browser_dom.py` | PASS | Visible DOM scoping and structural tags |
| `tests/browser_clipping.py` | PASS | Viewport clipping |
| `tests/browser_typography.py` | PASS | CSS headings, nested span, scaling, EPUB TOC |
| `tests/browser_popup.py` | PASS | Actual Chromium popup interactions |
| `tests/browser_deep_structure.py` | PASS | Tables, pseudo-text, images, Shadow DOM, links, EPUB |
| `tests/browser_reader_pagination.py` | PASS | Page selection, loose text, display contents, uncertainty |
| `tests/browser_titlepage_structure.py` | PASS | Title-page block extraction |
| `tests/epub_integrity.py` | PASS | ZIP/XML/spine/nav on 5 generated EPUBs |

These are synthetic/constructed DOM fixtures, not a Douban deployment test. They ran in the order above. The final integrity test depends on earlier scripts creating EPUB files in the system temp dir. This is an actionable test isolation defect, not an intrinsic product guarantee.

## Commands

```bash
npm test
python3 -m pip install -r requirements-dev.txt
python3 scripts/run_browser_tests.py
```

`python3 scripts/run_browser_tests.py` prints an explicit error if no system `/usr/bin/chromium` is present. Portable cross-platform browser selection is P0 work for Codex. `npm test` works without downloading runtime packages.

## Explicitly NOT verified

- Authentic logged-in Douban Reader DOM and user-consented, page-to-page capture: NOT RUN.
- W3C EPUBCheck on generated EPUB: NOT RUN.
- Microsoft Edge GUI or Windows-specific installation: NOT RUN here.
- Recovery of source publisher EPUB, unseen pages, copyrighted complete-book identity: NOT PROVEN.
- All iframe/occlusion/transforms/DRM Canvas/closed Shadow DOM and resource cases: NOT COVERED.

## New regression contract for every relevant change

For a DOM fixture, assert **all** of these where applicable:

1. Visible text and ordering in raw capture, including whitespace rules.
2. Structural evidence nodes and provenance (with explicit reason if excluded).
3. Save and JSON backup/restore preserve canonical capture content.
4. Stitch result matches confirmed or user-overridden seams, with no data loss.
5. EPUB XHTML content/structure, TOC reading order, internal links/images and escaped text.
6. Audit events for inaccessible or lossy content, or capture rejection when budgets exceeded.
7. ZIP/XML checks; official EPUBCheck separately if available.

Do not retroactively mark missing checks as passed. A regression suite that only tests export success is insufficient.
