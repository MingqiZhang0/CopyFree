# CopyFree: instructions for Codex and other coding agents

## Mission
Maintain CopyFree as a small, auditable Manifest V3 Chrome/Edge extension that **manually captures only the current, accessible, visible reading page**, preserves relevant DOM/CSS/layout provenance, and exports user-reviewed TXT or EPUB. The central goal is evidence-preserving document reconstruction, not extraction volume.

Read `CODEX_START_HERE.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, and `docs/TEST_MATRIX.md` before making significant changes. `README.txt`, `RESEARCH_AND_CHANGELOG.md`, and `TEST_REPORT.txt` document the delivered v1.10 baseline; they are historical evidence, not proof of broader compatibility.

## Non-negotiable behavior
- No automated page turning, scraping unopened chapters, exfiltration, DRM/captcha/paywall circumvention, hidden-page collection, or new persistent host permissions without explicit user approval.
- Never claim complete original-book recovery or 100% coverage merely because ZIP/XML checks pass. Closed Shadow DOM, protected frames, dynamically virtualized pages, Canvas content, generated CSS counters, and unavailable images can be inaccessible.
- **Do not silently remove or rewrite source text**. Preserve raw capture data, append-only page records, page identity, manual corrections, and provenance. Do not automatically deduplicate legitimate repeated text.
- Separate (1) what was observed in the accessible DOM, (2) semantic inferences, (3) user overrides, and (4) unsupported/unknown content. Emit actionable audit events for uncertain or lossy steps, and abort on hard resource limits rather than silently truncate text.
- Treat all webpage HTML, text, CSS, attributes, and imported JSON as untrusted input; escape XHTML, sanitize URLs and attributes, apply bounded parsing and storage, and never execute captured scripts.
- Keep everything local by default. Never log or commit real book text, browsing history, session JSON, tokens, screenshots of private pages, or other user data into the repository.
- Preserve backward-compatible import of `copyfree-session/v2`, `/v3`, and `/v4` or document and test a safe migration before changing the schema.
- Do not replace the DOM-evidence model with a string-only extraction pipeline. Compute a repeatable heading baseline within the selected reading area; font size alone is not a reliable heading identifier.

## Scope and architecture
- `manifest.json`, `popup.html`, `popup.css`: extension manifest and UI.
- `capture-structure.js`: injected bounded visible-DOM / computed-style / geometry / resource capture, audit events.
- `extract.js`: previous extractor retained for compatibility and tests; check actual call sites before changing.
- `popup.js`: tab/frame selection, local session persistence, recording, review, backup, export, user feedback.
- `stitch.js`: page-boundary decisions and merged blocks. Conservative rules, never destructive deduplication.
- `session-backup.js` + `evidence-codec.js`: session validation, backup/restore, lossless CSS evidence compression.
- `epub.js`: safe XHTML/EPUB renderer, manifest, navigation, reading order, resource handling.
- `tests/`: Node and Playwright tests; currently some browser tests hardcode `/usr/bin/chromium` and the EPUB integrity check depends on earlier test output files. Make these portable before advertising universal CI.

## Test commands
- `npm test` -- 7 existing Node test files (no npm runtime dependencies).
- `python3 scripts/run_browser_tests.py` -- ordered Chromium/Playwright tests, requires `pip install -r requirements-dev.txt`; ensure Chromium is available. Some upstream tests currently require `/usr/bin/chromium`.
- `node --check <file.js>` for each edited JavaScript file.
- If available, run official W3C EPUBCheck on generated EPUBs in addition to existing structural integrity tests. Report its result separately; never imply it ran when it did not.

## Working method
1. Reproduce a real defect or missing evidence with a minimal DOM fixture and a failing test first.
2. Trace DOM capture -> session v4/backup -> stitching -> XHTML/EPUB -> audit. Correct the source of information loss rather than patching presentation alone.
3. Keep changes small enough to review but substantive enough to complete a coherent milestone. Do not stop after a plan or a one-line edit when the objective and tests are clear.
4. Run all relevant tests. Preserve existing permissions and behavior unless the user explicitly changes requirements.
5. In your final report provide: changed files, user-visible effect, command-by-command test results, known gaps, data migration implications, and reproduction steps. Distinguish simulated DOM tests from authenticated reader tests.
6. If a real logged-in reading page or original source document is required, do not invent a sample or claim that it was tested. Continue with local fixtures where possible, and list precisely what *user-provided, privacy-sanitized* evidence would unblock the remaining part.

## Review/acceptance gates
Changes are not finished merely because one sample EPUB opens. Require captured-text coverage checks, unchanged text order, round-trip backup, correct internal anchors/links and resources, safe URL handling, and no regression of title-page metadata. Use official EPUBCheck for conformance claims and real-reader comparison for real-reader claims.

## Priority
Start with `docs/ROADMAP.md` P0 and the task in `CODEX_START_HERE.md`. Do not silently expand permissions, add remote collection, or invent requirements. You may change the implementation to meet the existing intent, but every semantic redesign requires evidence and tests.
