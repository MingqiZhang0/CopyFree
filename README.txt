CopyFree v1.10.0 - visible DOM evidence and structure-aware EPUB
===============================================================

Chrome / Edge | Manifest V3 | Local processing | Manual page capture

PURPOSE
-------
The extension collects evidence from the currently displayed, user-accessible
reading page: visible text, a bounded DOM tree, computed CSS, geometry, relevant
attributes, page identity, text-level structure and eligible image pixels. It
keeps this evidence in a locally stored session and a portable JSON backup,
then produces TXT or EPUB. No automatic page turning, downloading unopened
chapters, DRM bypass, remote server, or background network crawler is included.

The evidence is NOT the complete publisher's original EPUB, nor a guaranteed
one-to-one snapshot of the whole web page. A page outside the user's screen or
outside the chosen reading subtree is not collected. Uncertain/unsupported
content is noted in an audit report.

INSTALL / UPGRADE
-----------------
1. Back up v1.8/v1.9 records using the old version's JSON export before upgrade.
   Save a TXT copy too. v1.7 only exports basic text.
2. Unzip CopyFree_v110.zip. The folder CopyFree_Extension_v1_10 contains
   manifest.json, popup.html, JavaScript code, icons, tests and documentation.
3. New install: chrome://extensions (or edge://extensions), enable Developer
   mode, click Load unpacked, and select CopyFree_Extension_v1_10.
4. Upgrade while keeping the EXISTING extension ID and local chrome.storage:
   do not remove the existing extension. Make a backup copy of the original
   installed folder; copy the CONTENTS of v1.10 into that same original folder,
   then click Reload on the extension card. Merely loading from a new folder
   does not guarantee preservation of the previous local-storage identity.
5. If installing from a new location, use Import JSON backup to restore v2/v3
   data. v1.10 writes copyfree-session/v4. Older sessions do not magically gain
   new structural/CSS evidence.

WORKFLOW
--------
1. Open the desired page in a normal, authorized HTTP/HTTPS reading website.
   CopyFree does not turn pages for you.
2. Click + Record current page; review duplicate/gap warnings. When the
   selected reading subtree exceeds an evidence budget, recording is ABORTED
   with an error rather than silently truncating the text.
3. Continue manually turning pages and recording. Use the adjacent-page seam
   editor to review inferred continuation vs new paragraphs. Text is never
   deduplicated automatically.
4. Use the per-block editor to correct heading levels or revert automatic
   inference; source text, DOM evidence and capture time stay unchanged.
5. Export TXT or EPUB; export JSON backup and Audit Report regularly.
   The audit report records capture warnings and EPUB output warnings, including
   unsafe links, inaccessible media or unsupported generated content.

WHAT v1.10 ADDS TO v1.9
----------------------
* New capture-structure.js captures the VISIBLE, SELECTED content subtree,
  preserving nested element/text nodes, attributes (excluding active handlers and
  sensitive form state), DOM order/path/selected ancestors and page provenance.
* For each relevant visible element, iterates the complete computed CSS
  property collection available through getComputedStyle(), with a shared
  deduplicated style dictionary. It also records useful visual summaries,
  element/client rectangles and visible-text Range rectangles.
* Supports ordinary block text and direct loose inline text, tables/captions,
  lists, links, quotations, headings, ruby/rt, sub/sup, preformatted text,
  selected CSS ::before/::after literal text, open Shadow DOM, and embedded
  origin-clean PNG image pixels within resource budgets.
* Saves CSS dictionaries losslessly with native gzip+base64 when beneficial;
  no server calls. If gzip is unavailable or unhelpful it preserves raw CSS.
* New structure-aware EPUB serializer maps a safe subset of DOM semantics,
  escaped text, safe hyperlinks, tables, ruby, relative typography, highlights,
  chapter/section hierarchy, internal IDs/anchors and embedded images.
* New copyfree-session/v4 backup format preserves DOM tree + style dictionary,
  provenance, geometry, warnings and manual corrections. v2/v3 import remains.
  Compressed-CSS imports are decompressed and checked before replacing records.
* Separate machine-readable Audit Report JSON for each captured page and the
  resulting EPUB. The report is not an EPUBCheck certificate.
* Retains the v1.9 manual text-block correction, per-page append-only model,
  duplicate/gap warnings and rollback on failed local-storage writes.

KNOWN LIMITS / PLEASE READ
--------------------------
- Not full page reconstruction and not a proof of publisher text completeness.
  Closed Shadow DOM, inaccessible frames, unseen/virtualized pages and some
  occluded/canvas-drawn text may be inaccessible. Pseudo-element counters,
  CSS background images and SVG visuals may not translate losslessly.
- The reader's CSS and current visual geometry reflect the user's browser,
  font/zoom/theme and viewport, not necessarily the source EPUB layout.
- Some visible elements are excluded as reader controls/navigation; unsupported
  elements produce warnings where detectable, but false negatives remain.
- Structural classification and cross-page joins can be uncertain; verify.
- Only selected EPUB semantics are translated; computed CSS evidence is NOT
  blindly injected into an EPUB. This is intentional for safety and portability.
- Data/resolution budgets: up to 300 pages, 400,000 characters per session,
  about 7 MiB stored JSON; per capture 3,500 elements, 160,000 inspected
  characters, 360 distinct CSS styles, about 2.8 MB serialized evidence,
  up to 6 embedded images/1.2 MB combined PNG; some limits abort recording.
  Large collections should be exported in separate backed-up batches.
- JSON backups can contain text, image data, URLs and some page attributes.
  Keep them private. Recording should respect copyright and website terms.
- NOT tested against an authenticated real Douban Reader page in this session.
  No official EPUBCheck conformance test has been completed. ZIP/XML consistency
  does NOT imply full EPUB specification conformance.

REPRODUCIBLE TESTS
------------------
With Node.js 22 and Python Playwright + Chromium + lxml:
  for f in tests/*.test.cjs; do node "$f"; done
  python tests/browser_dom.py
  python tests/browser_clipping.py
  python tests/browser_typography.py
  python tests/browser_popup.py
  python tests/browser_deep_structure.py
  python tests/browser_reader_pagination.py
  python tests/browser_titlepage_structure.py
  python tests/epub_integrity.py

For rigorous deployment acceptance, compare each captured page with the actual
reader DOM, validate exported EPUB using official EPUBCheck, and proofread a
full chapter including boundaries, headings, footnotes and media.

Research and change details: RESEARCH_AND_CHANGELOG.md
Verification details: TEST_REPORT.txt
SHA-256 manifest: SHA256SUMS.txt
