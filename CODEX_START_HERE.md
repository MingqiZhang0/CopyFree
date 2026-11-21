# CopyFree v1.10 -> Codex: project ownership transfer

## Copy/paste this as the FIRST Codex task

You are taking over engineering maintenance of CopyFree starting from the delivered v1.10.0 repository. Do not begin with a superficial plan or jump to v1.11 marketing. First read `AGENTS.md`, `README.txt`, `RESEARCH_AND_CHANGELOG.md`, `TEST_REPORT.txt`, and the `docs/` files; inspect the actual implementation.

Work toward a substantive, reviewable P0 stabilization milestone in this task:

1. Run the Node tests and browser tests and independently record the exact baseline. Check the provided historical test claims rather than assuming them.
2. Fix test portability: several Playwright tests hardcode `/usr/bin/chromium`, while `tests/epub_integrity.py` relies on generated files in `/tmp`. Make tests runnable in a clean development environment, with reliable setup/teardown and no unrelated stale artifacts. Add a proper full-suite CI workflow that includes Chromium tests, not just the existing Node-only CI. Keep changes reversible.
3. Conduct a focused traceability audit of `capture-structure.js` -> `popup.js` -> `session-backup.js` -> `stitch.js` -> `epub.js`. Look for evidence loss, duplicated/missing visible text, incorrect frame/page selection, a mismatch between structure text and actual text, unsafe URLs or attributes, resource omissions, and session corruption. Write minimal browser fixtures demonstrating the highest-priority confirmed defects and fix them. Do not replace all code just because it is compact.
4. Validate generated EPUB with the official W3C EPUBCheck if installation is possible. If unavailable, mark `NOT RUN` and keep the internal ZIP/XML checks explicitly separate.
5. Preserve the current extension permissions and manual-visible-page scope. Do not implement automatic paging, hidden content extraction, DRM bypass or remote scraping. Never silently deduplicate or rewrite the captured text.
6. Update documentation and tests, then deliver an explicit completion report with diffs, verified tests, outstanding limitations, and how to reproduce the result. Prioritize correctness and non-destructive changes over new UI features.

Do not stop after merely outlining the work. Complete the coherent P0 milestone in this task, continuing through code changes and tests unless truly blocked by external access or permissions. If authenticated Douban Reader pages are unavailable, acknowledge this and continue with synthetic DOM fixtures; never fake a real-world pass. Keep future P1/P2 issues in `docs/ROADMAP.md` rather than prematurely marking them done. For an inaccessible real-reader case, precisely request the minimum sanitized DOM/capture evidence needed.

## Project state at handoff

- Version: `1.10.0`, Chrome/Edge Manifest V3 extension with **manual** visible-page capture.
- Baseline in this delivered repository is the v1.10 release; the handoff files here do not change functional extension JavaScript.
- v1.10 historical tests reported 7 Node groups and 8 browser/EPUB groups passed. Independently rerun these in your own environment.
- Confirmed **not** independently tested: official EPUBCheck, authenticated real Douban Reader DOM, Microsoft Edge GUI, publisher-source completeness.
- No user book/backup data is included. Do not treat prose in this repository as a substitute for original page DOM evidence.
- There is no preconfigured GitHub remote; set up a repository only with the user's authorization.

## Next milestones

Follow `docs/ROADMAP.md`. First finish P0 portability and evidence-safety before deeper support for complex reader DOMs. Real-reader compatibility requires user-provided lawful samples; do not guess their structure. Long-running improvements should be split into reviewed, rollback-safe commits, with test results and no silent scope expansion.
