# CopyFree roadmap and acceptance contracts

## Baseline: v1.10.0 (SHIPPED, not fully externally certified)

Known supported flows: manually capture accessible visible-page text; retain bounded DOM/CSS/geometry evidence and audit events; page continuation review; session v4 JSON backup with v2/v3 import; TXT and safe-subset EPUB generation. Historical synthetic tests pass; no authenticated Douban Reader test or official EPUBCheck proof exists.

## P0: engineering handoff and correctness

P0 includes the portable harness, hidden generated text filtering, emitted
same- and cross-chapter anchor resolution, and depth-limited backup validation.
The bounded malformed-input suite covers DOM and CSS evidence and verifies that
failed imports leave the active session intact. See [the test matrix](TEST_MATRIX.md).
Frame selection still depends on results available to the extension and its
current-reader/main-frame heuristic. Broader frame and DOM reconstruction
remain in P1/P2. Hosted CI verification requires a configured remote.

1. **Portable test harness.** Eliminate hardcoded `/usr/bin/chromium`; allow standard Playwright browser installs and configurable Chromium binary. Remove `/tmp` output coupling in `epub_integrity.py`; run tests in an isolated temporary directory with reliable cleanup. Provide a full browser CI workflow after making it work locally. Keep a separate fast Node-only job.
2. **Traceability audit.** Create a test matrix from visible browser DOM through `contentTree`, local session, JSON backup, seam join, EPUB XHTML and audit report. For each confirmed dropped node/attribute/char/anchor, add a failing regression test first and a targeted implementation fix. No synthetic "100% complete" claims.
3. **Untrusted input handling.** Fuzz import JSON limits and malformed trees, script-like URLs, hostile style values and special XML characters. Verify no executable HTML/script survives EPUB export. Enforce refusal or explicit audit event on loss.
4. **EPUB conformance.** Run official EPUBCheck on generated fixtures where possible, fix reported normative errors, and preserve internal ZIP/XML checks as independent tests. Never declare EPUBCheck passed if it was not executed.
5. **Performance / data safety.** Test storage and compression budgets, save failure rollback, handling of large CSS dictionaries, and repeat capture / missing explicit page numbering. Keep user edits and original text intact.

**P0 exit criteria:** one reproducible full test command + CI (Node and Chromium) passing from a clean checkout; official EPUBCheck result reported truthfully; at least one verified evidence-flow regression closed with before/after fixture; no regression of previous 7 + 8 test groups; updated docs, and reviewable commit/PR. If official validator is unavailable, report this gate as blocked, not passed.

## P1: richer evidence and uncertainty semantics

P1-A delivers top-document selection, clipping and sampled coverage evidence,
and a local redacted current-page diagnostic. Synthetic coverage and limitations
are recorded in [the test matrix](TEST_MATRIX.md). Authenticated reader acceptance
still needs a user-triggered diagnostic from an affected current page.

- Validate visibility with nested scroll boxes, CSS transforms, text hidden behind overlays, `display: contents`, pseudo-element generated text, inline layout breaks, and different zoom/font sizes.
- Evaluate authorized child-frame capture only with proven top-viewport mapping,
  including nested scrollports and transforms. Validate complex paint effects and
  pointer-transparent overlays before relying on hit testing for those cases.
- Preserve footnote/link IDs, headings, ruby, list nesting, tables with row/col spans, images and alt text. Do not assume page DOM or CSS equals original EPUB.
- Define a schema for typed audit codes, source paths, high/medium/low confidence and non-lossy user overrides.

**P1 exit criteria:** independently reproducible fixtures for all changed cases, unchanged raw-text order, safe output, storage roundtrip, explicit unknowns.

### P1-B implementation and open validation

The normal popup exposes four operations. Maintenance retains the existing
diagnostics and recovery path. Captured text leaves have optional composed
positions and unresolved pseudo-elements retain their computed style reference.

Next, prove top-document clipping and occlusion for same-origin embedded
readers before enabling frame capture. Include nontrivial transforms,
nested scrollports, and an inaccessible-frame negative case. Profile storage
and latency over long synthetic sessions. Authenticated reader and Edge GUI
checks remain open.

## P2: EPUB reconstruction fidelity

- Verify chapter topology, TOC nesting, reading order, link/footnote resolution, images and semantic structure across multi-page captures.
- Distinguish continuation proven by stable identifiers from heuristic guesses; preserve user-confirmed seam overrides.
- Improve EPUBCheck conformance and semantic XHTML while keeping unsafe source HTML/CSS out of EPUB.

**P2 exit criteria:** EPUBCheck passes on all fixtures; no text loss or unacknowledged structural loss; reviewable source-to-EPUB audit.

## P3: lawful real-reader validation and release

- Obtain user-approved, privacy-sanitized DOM/capture/audit samples from the actual authenticated reading UI. Never use cookies, session secrets, automated hidden-page access, DRM bypass or remote crawling.
- Compare sample visible reader text with captured raw text and exported EPUB in reading order; test page boundaries, headings, typography, title page, footnotes and media.
- Test Chrome/Edge where available; document browser and OS combinations actually exercised.

**P3 exit criteria:** stated real-reader test cases pass, known exceptions remain explicit, install/upgrade/rollback instructions verified. Publisher-source completeness requires independent publisher-source evidence; do not claim it otherwise.

## Rules for changing the plan

Keep existing scope locked unless the user explicitly approves a change. Work in integrated, testable milestones, not endless research, oversized rewrites or short cosmetic patches. Problems found in P0 may change ordering; document reason, regression case, and acceptance conditions in the PR.

### P1-C public-preview findings

The first public Douban preview reproduced a quotation promoted to a heading.
The targeted correction and Chromium reproduction are documented in
[the test matrix](TEST_MATRIX.md). Keep child frames disabled pending reliable
top-viewport mapping. Counter recovery, long-session profiling, authenticated
reader, real extension popup, and manual pagination comparisons remain open.

P1-C now stores pages transactionally in IndexedDB and validates backups above
40 MB through 300 pages. The next storage constraint to profile is whole-backup
heap usage on lower-memory devices. Frame host diagnostics distinguish
clipping, simple occlusion and unavailable documents. A proven mapping from
child glyphs through every ancestor frame is still required for frame capture.
Quoted visual CSS content with an accessibility suffix is supported.
Counter and custom marker evaluation remain open, as do logged-in comparison
and manual pagination identity verification.

P1-C adds a separate immutable observation layer for the current selected
composed subtree. Further work on unavailable frame descendants, closed
shadow boundaries and generated counter glyphs needs independent browser
evidence. The historical-derived marker makes the provenance gap explicit
for sessions predating this layer.

P1-C supports offline reprocessing of an explicit subset from stored evidence.
Future work can expand acceptance for generated text, nested blocks, and
media-backed structures without changing the scope of raw collection.
Continue measuring exclusion boundaries on real reader states, particularly
frame layout and offscreen wrappers with positioned descendants.

### P2-A installed browser and multi-page acceptance

The installed MV3 Chromium regression covers native toolbar capture, restart,
three page selections, real clipboard and downloads, backup/restore, and
XHTML/TOC/spine verification. The public preview received a separate
single-page installed extension check. Retain open coverage for authenticated
or multi-page real-reader sessions and standalone EPUB reader rendering.

### P2-B cross-page evidence and reading quality

An observed live DOM text node can justify one contiguous or verified partial
overlap seam without editing source observations. Replaced nodes, richer
multi-node overlaps, and websites that expose no stable cross-page offsets
remain conservative. EPUB note semantics and an XHTML display check are
covered, and official EPUBCheck is required in CI. Standalone EPUB readers
and authenticated or multi-page real-reader sessions remain open.

### P2-C structured EPUB milestones

Nested lists, declared starts, table containers with line breaks, simple
generated strings and bitmap dimensions have regression coverage. EPUB.js
opens actual generated archives in an optional validation lane. P3 should
compare browser-visible source and reader output on consented multi-page
and authenticated reader samples. Independent desktop and mobile reader
compatibility, complex CSS counters and cross-page list numbering remain open.

### P3 release decision

1.11.0 RC1 is a limited unpacked candidate for the tested Windows Chrome
and Edge flows on the Standard Ebooks scroll sample. The observed
Wikisource annotation mismatch remains outside acceptance. Douban
coverage is the public single-page fixture, with authenticated reader
compatibility unverified. Keep native multi-page reader comparisons,
desktop/mobile EPUB readers and more public site layouts as open
requirements for broader release claims.

### RC1 capture refusal follow-up

Offscreen CSS budget pollution is fixed, with an installed-extension
regression and user-readable rejection reason codes. The reported original
reader was not identified. Confirm its failure code and exact TXT/EPUB
result before calling this incident closed or expanding the release scope.
