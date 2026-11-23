# Test matrix and evidence standards

The semantic output regression in `stitch.test.cjs` covers marked physical
pagination, repeat recordings, linked numbers, unknown media, exact UTF-16
continuation, and conservative handling without original range evidence.
`epub.test.cjs` checks that glyph wrappers collapse while definitions and
direction and language attributes survive. Its synthetic publication also
runs through the official EPUBCheck suite.

The same regressions cover synthetic Douban reader chrome and source-marked
`dfn[splited]` fragments, including multi-character and empty offline fragments.
They keep a genuine heading, anchored and accessible spans, linked annotations
and a same-name heading with insufficient pagination evidence.

`browser_reader_pagination.py` also exercises the observed single- and
triple-count annotation control through Chromium capture, v4 backup and
restore, offline rebuild, stitching, TXT and EPUB. It keeps a literal
numeric paragraph and checks the distinct formal footnote reference and target.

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

## P0 reproduction

```sh
python -m pip install -r requirements-dev.txt
python -m playwright install chromium
npm run test:full
```

On Linux, use `python -m playwright install --with-deps chromium` if system dependencies
are missing. Set `COPYFREE_CHROMIUM` to an absolute browser executable path to override
Playwright's bundled Chromium. The Chromium workflow runs syntax checks, Node and the
browser suite. The separate Node workflow remains available.

The browser suite generates its own EPUBs inside a fresh temporary directory,
runs the internal ZIP/XML checks there, then removes its artifacts. To include
official validation, set `COPYFREE_EPUBCHECK_JAR` to the absolute path of the jar
inside an unpacked W3C release and make Java available on PATH.

## Independent P0 verification on Windows

- Baseline Node v24.18.0 passed all seven groups. With Python 3.14.2 the
  delivered browser runner first stopped at missing lxml. After dependency
  installation it stopped at the hardcoded Chromium path. Zero baseline
  browser groups executed through the delivered runner on Windows.
- After the fixes, `npm run test:full` passed syntax checks for seven JS files,
  all seven Node groups and all eight Chromium/EPUB groups using Playwright
  1.64.0. Internal ZIP/XML checks passed on seven freshly generated EPUBs.
- Official W3C EPUBCheck 5.4.0, enabled for that same run, validated all seven
  EPUBs with zero errors and warnings under its EPUB 3.4 rules. The GitHub
  Actions job was added locally and has no hosted result yet.
- The deep-structure fixture reproduced two product failures before their
  fixes. A hidden CSS pseudo-element entered captured text, and the EPUB linked
  to a footnote paragraph whose rewritten ID was missing. EPUBCheck reported
  RSC-012 for that dangling fragment.
- The fixture checks visible text and block order, v4 tree/style/audit/raw
  text round-trip, stitched block text, hidden text exclusion in XHTML,
  footnote target resolution, unsafe URL rejection and PNG embedding.
- Capture and export fixes require no session migration. Existing captures
  retain their text, including any previously captured hidden pseudo-text.
  Re-export can repair same-chapter footnote links when source IDs survived.

The popup fixture uses mocked extension APIs. For authenticated-reader follow-up,
provide a minimal sanitized HTML fragment of the affected visible reading area
and, for the same page, the matching sanitized block and audit entries with
expected visible text order. Preserve relevant computed styles, clipping
geometry, source IDs and frame relationship. Add a second adjacent page only
for a seam issue. Replace book text with placeholders and omit cookies,
credentials, full URLs, and full session backups.

## P0 follow-up regression evidence

| Case | Before the fix | Regression contract |
| --- | --- | --- |
| Cross-chapter fragment | The captured `#note-target` produced unresolved-link warnings and no EPUB destination. The duplicate fragment still resolved to a local target. | Resolve the repeated unique reference to the second XHTML file and assert that its ID identifies the expected paragraph. Preserve the existing same-chapter footnote and reject ambiguous, missing and unsafe links with audit warnings. |
| Nested backup | A 91-edge DOM tree was accepted. A 2,000-edge tree raised a native stack overflow in the delivered validator. | Accept depth 90 (root depth zero). Reject depths 91, 128 and 2,000 with the same domain error. Exercise an in-memory cycle, malformed nodes, handler attributes and text and node budgets. |
| Compressed evidence | A plain style array let malformed gzip bypass the popup's gzip check and overwrite storage. | Reject malformed gzip, incorrect expanded lengths and invalid inflated style dictionaries. In Chromium, keep storage and the visible page count unchanged when a two-page import fails on page two. |

Fragment-only links resolve against emitted anchors across the entire book.
Duplicate emitted source IDs are ambiguous even when one target shares the
link's chapter. URL references with a path or authority retain the existing
external URL policy. The format stays v4 and the fixtures exercise all three
accepted envelope versions.

Follow-up verification on Windows passed `npm run test:full` with 7 syntax
checks, 8 Node groups, and 8 Chromium/EPUB groups. Internal ZIP/XML checks and
official EPUBCheck 5.4.0 each passed on 7 freshly generated files. EPUBCheck
reported zero errors and warnings. The two GitHub Actions workflows were
reviewed locally. Hosted execution is unverified because no Git remote is
configured.

## P1-A synthetic visibility and diagnostic matrix

| Situation | Expected evidence | Fixture |
| --- | --- | --- |
| Hidden first reader marker, second visible; two eligible markers | Select the second; abort ambiguous selection | browser_visibility |
| Nested overflow, partial horizontal clipping, scrolled-away or wrapped text | Keep sampled visible characters, record clipping and retain order | browser_visibility, browser_clipping |
| Translation, CSS zoom, nonzero opacity, rotation | Geometrically eligible text remains; rotation is uncertain | browser_visibility |
| Simple opaque positioned overlay | Excluded samples with path and opaque-cover audit | browser_visibility |
| Translucent overlay | Uncertain; retain geometrically eligible text and audit | browser_visibility |
| Display none, zero opacity, visibility override, display contents | Exclude hidden text; retain restored child visibility and boxless content | browser_visibility, browser_reader_pagination |
| Visible and hidden pseudo-text | Preserve supported rendered strings and audit exclusions | browser_deep_structure |
| Open Shadow DOM, slot, closed Shadow DOM | Retain accessible composed text; audit opaque content | browser_visibility, browser_deep_structure, browser_reader_pagination |
| Iframe marker and private URL | Request top frame only; ignore child return; no sensitive fields in preview or downloaded JSON | browser_popup, browser_visibility |
| Source-to-EPUB | Optional geometry and audit survive backup, manual seam and EPUB; opaque-covered fixture text stays absent | browser_visibility |

The old capture selected the hidden first current-page marker in
`browser_visibility.py`, failing the page-number assertion. Removing that
marker exposed three more failures on the P0 commit: `ABCDEFGHIJ` and
`Covered text` were retained, and `Restored visibility` was lost. The new
fixture also caught the loss of direct Shadow Root text and a collapsed word
separator during per-character sampling. Before the popup scope change, a child
result with a reader marker outranked an ordinary main frame. Hit testing
samples paint indirectly. Rotated clips, masks,
pointer-transparent overlays, partial media pixels, pseudo-element geometry,
and complex stacking remain incomplete. Frame-local text is outside this
milestone's capture scope.

### Manual authenticated-reader diagnosis

1. Open the affected page yourself in the authorized reader.
2. Open CopyFree, run `CopyFreeOpenMaintenance()` in the popup DevTools console and expand **当前页可见性诊断**. Click **诊断当前页**.
3. Review the redacted JSON preview. Click **下载脱敏 JSON** to save the same
   summary. It does not append a page or modify an existing session.
4. Share the preview or file only if appropriate. For a reproducible mismatch,
   add the smallest relevant DOM fragment with text replaced by placeholders,
   necessary computed styles and bounds, and the expected visibility/order.
   Omit credentials, private URLs and complete backups. Add an adjacent page
   only if the mismatch involves a seam.

Authenticated Douban and Edge GUI acceptance remain unverified.

Windows P0 baseline passed 8 Node and 8 Chromium/EPUB groups. P1-A
`npm run test:full` passed 7 JS syntax checks, 8 Node groups, and 9
Chromium/EPUB groups. Internal integrity checks and official EPUBCheck
5.4.0 passed on all 8 freshly generated EPUBs, with zero EPUBCheck errors
or warnings. Hosted CI remains unverified.

## Historical handoff verification gaps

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

## P1-B regressions

- `browser_popup.py` asserts the four visible buttons before entering
  maintenance and exercises record, EPUB export, heading overrides, restore
  validation and the redacted diagnostic with mocked extension APIs.
- `browser_deep_structure.py` checks the original composed positions of text
  leaves around an inline element. It round-trips the evidence tree and CSS
  dictionary through v4 and checks generated EPUB text, anchors and resources.
  P1-A returned an unresolved counter expression without its CSS dictionary
  reference. The fixture checks that the new reference survives and that the
  literal counter expression stays out of captured text.
- `resilience.test.cjs` checks that repeat and gap evidence is saved without
  confirmation and a failed append still rolls back.

## P1-C real-browser observation and regression

On 2026-11-21, Playwright Chromium 156.0.8078.4 on Windows 11 build 26300,
using a fresh unauthenticated context at 1280 × 900 and device scale 1,
opened the [Douban public catalog entry](https://read.douban.com/ebook/154591703/)
and its [first preview entry](https://read.douban.com/reader/ebook/154591703/toc/1/).
The preview returned HTTP 200 and displayed preliminary reading content.
Wait for `.curr-page p.quote` after DOMContentLoaded, then run
`captureStructuredPage('screen-strict')` in the current document.
Compare text equality in memory and record only structural facts.

- Three ordinary `div.page` boxes used top-level DOM. No iframe or canvas
  appeared. The boxes began at x = −401, 293 and 987 CSS px. All had
  `display:block`. The middle 694 × 900 box carried `curr-page` and
  was the only selected root. The capture reported no page number.
- A visible `h3` used 14 px. A `p.paragraph.center.quote` used 16 px,
  32 px line height, weight 400 and centered alignment. The preview
  produced four blocks. At e17197a, the quote scored as a heading from
  relative size 1.2 and centering. After the fix, the same capture's block
  order is heading, paragraph, quote, paragraph. Raw text compared equal
  in memory and the source class persisted. No original text or runtime
  snapshots were retained.
- Gutenberg returned HTTP 503 and the Wikisource auxiliary sample timed out.
  These outcomes provided no auxiliary reading evidence. Manual pagination,
  login-only content, and extension installation and export on the real
  page were outside this validation. The real-page check executes the
  production capture function in Chromium.
- The synthetic regression in `browser_reader_pagination.py` reproduces
  the same score and heading misclassification with e17197a. Run it with
  `python tests/browser_reader_pagination.py`. The fixed version checks
  exact text order, v4 content-tree round-trip, stitched TXT text, EPUB
  blockquote semantics and absence from EPUB navigation. The full suite
  also checks ZIP/XML and can run official EPUBCheck on this fixture.

### P1-C long-session and complex layout regression

Run `python tests/browser_long_session.py`. It uses a persistent Chromium
profile and real IndexedDB on a routed synthetic origin. It exercises the
production capture, persistence, backup, stitch and export modules directly.
At each size it closes the browser, reopens the same profile, restores to a
second database record, checks ordered text, DOM trees and full CSS dictionaries,
and verifies EPUB ZIP/TOC. It also tests old-store migration, stale writes,
legacy cleanup failure and repeated transactions that fail after an earlier
page write has been queued. Synthetic DOMs alternate ruby and emphasis, lists,
and tables, with unique text and style values. The fixture keeps CSS catalogs
uncompressed to exercise the larger compatible archive representation.

Local Windows run, in decimal MB. Capture and persist times cover the
increment since the previous checkpoint. Backup restore timings cover archive
parsing and validation, and exclude the separate destination write.

| Pages | IndexedDB origin estimate MB | Backup MB | Capture + save ms | Reopen load ms | Backup ms | Parse + validate ms | TXT ms | EPUB ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 0.32 | 2.24 | 214 | 21 | 23 | 34 | 1 | 3 |
| 50 | 2.35 | 11.23 | 715 | 56 | 80 | 148 | 1 | 5 |
| 100 | 7.04 | 22.44 | 991 | 93 | 148 | 341 | 2 | 8 |
| 200 | 12.65 | 44.92 | 1917 | 164 | 288 | 627 | 2 | 18 |
| 300 | 15.54 | 67.36 | 2232 | 228 | 446 | 879 | 3 | 19 |

The origin estimate can include transient database overhead. Chromium's
coarse heap sample was approximately 435 MB after the 300-page verification,
including multiple copies created by assertions. It is a point sample,
not renderer peak memory. Real disk quota exhaustion was not induced. The
old aggregate JSON guard rejects the fixture before the 50-page checkpoint.

The deep-structure fixture previously lost a visual CSS string when computed
content also contained a slash-separated accessibility alternative. The new
case asserts the visual prefix and suffix, retains the computed style and
round-trips the evidence to EPUB. Unresolved counters still produce audit
entries and stay outside text. The visibility fixture verifies host geometry
under scroll, nested embedding, rotation, a sandboxed frame and an opaque
cover. Child text stays outside the capture.

### Additional public Douban runtime samples

In unauthenticated Chromium 156 on Windows 11, the first publicly linked
previews for [sample 51332391](https://read.douban.com/ebook/51332391/) and
[sample 26395006](https://read.douban.com/ebook/26395006/) both returned HTTP
200 and used three page boxes with a 694 px current box. The selected samples
had no iframe, captured images, generated text or explicit page number.
A visible H3 used 14 px and visible paragraphs used 16 px. Inspected paragraphs
did not carry `data-paragraph-id`. The first capture yielded two headings
and 13 paragraphs, with 400 captured text leaves. Resizing from 1280 × 900
to 900 × 700 yielded two headings, ten paragraphs and 277 leaves. The second
capture yielded one heading, two paragraphs and two quotes at both sizes.
These are capture comparisons against runtime DOM summaries. They establish
neither cross-page paragraph identity nor behavior of other reader modes.
Manual page transitions, authenticated pages and the installed extension
toolbar action remain unverified.

### Immutable DOM observations

Run `python tests/browser_visibility.py` for the independent Chromium DOM
baseline. It reads nodeValue, ordered attributes, Range rectangles and computed
CSS before collection, then compares the raw row and CSS dictionary. The
partially clipped fixture retains the original ten characters with a visible
range of [0, 5); the EPUB does not include the clipped suffix. It also checks
nested inline ancestry, original whitespace and Unicode, open shadow and slot
evidence, and excluded hidden, adjacent, and frame text. The deep-structure
fixture checks that a counter expression and its resolved style remain
observable even though the actual generated glyphs remain unavailable.

The persistent Chromium suite checks raw observations at all five size
checkpoints across reopen and backup, and rejects attempts to replace saved
observations via a normal update. The 300-page run with the new layer produced
a 69.19 MB JSON backup. A separate in-memory run on the public Douban trial
recorded 51 rows, including two exclusion rows, and verified exact backup
round-trip for the original rows and compressed CSS. No source text was logged.

### Offline rebuild and independent observation audit

Run `python tests/browser_reader_pagination.py`. The zero-size overflow
wrapper previously dropped the visible positioned child from original rows
and derived text. The fixture now verifies both. The quote comparison closes
Chromium, restores its backup in Node and passes only original rows and CSS
to both the legacy quote-rule model and the new analyzer. It checks original
equality, the old EPUB heading/TOC, the new blockquote and inline emphasis,
and source witnesses. The persistent Chromium test uses the same production
preparation path at 10, 50, 100, 200 and 300 restored pages and exports EPUB.

On Windows Chromium 156.0.8078.4, a public Douban preview was examined at
1280 × 900. In one synchronous evaluation an independent native childNodes
walk and Range/CSSOM read observed 52 current-root elements and text nodes.
The 51 retained rows matched for path, text or tag and attributes, computed
style, and full rectangle values. One row was explicitly excluded by the
hidden/outside rule. No mismatches were observed in that selected root.
Backup round-trip retained the observations. On the same public preview the
production preparation path rebuilt all four blocks and produced a 6,190
byte EPUB in memory with zero fallback decisions. This exercise used the
production collector on a real page. The installed toolbar action and
authenticated reader remain unverified.

## P2-A installed extension verification

Run `python tests/browser_installed.py` with Playwright >= 1.64 and the
bundled full Chromium. The ordered browser runner includes this test and adds
its EPUB to the ZIP/XML and optional EPUBCheck checks. The CDP toolbar action
grants real activeTab permission. The installed manifest has no persistent host
permission. A chrome:// page is rejected by the extension UI.

Verified on Windows 11 with Chromium 156.0.8078.4. Three explicit fixture
page selections produce three toolbar recordings, including after a browser
restart. Follow-up original extension controls run in a background extension
document because the headless toolbar popup can close on focus loss. The test
checks clipboard (allowing Windows CRLF), complete TXT (UTF-8 BOM decoded),
complete per-chapter XHTML paragraphs, spine, two distinct same-title TOC
targets, inline emphasis, a quote and a valid internal note target. It restores
the downloaded backup through the file input and compares the original evidence
objects for all pages. Audit checks distinguish a matching paragraph seam from
an uncertain overlap, verify original witnesses from both pages, and reject
reconstruction fallback for this fixture.

Before the seam fix, a matching ID joined ABCDEFGHIJ and HIJKLMNOP into a
single paragraph containing two occurrences of the overlap. The fixed output
retains the complete visible content on both pages with a paragraph boundary
and explicit uncertainty.

Set `COPYFREE_PUBLIC_PREVIEW=1` for the optional public-network run. The
[Douban preview](https://read.douban.com/reader/ebook/154591703/toc/1/) was
recorded by the installed toolbar popup in a separate profile. Downloaded TXT
contained the visible quote as a line, and the EPUB contained it as a quote
with no matching navigation entry. Download files were removed from the test
output, and no reading text is retained in the repository. This is single-page
public-preview verification. Authenticated flows and standalone EPUB reader
rendering were not exercised.

## P2-B source ranges, note semantics and validation

`node tests/stitch.test.cjs` distinguishes weak Chinese, English,
punctuation and space boundaries from provenance-backed contiguous and
overlapping ranges. It also checks ID reuse, chapter conflict, repeated page
observations, exact output ranges and unchanged source objects. The previous
single-character test classified the coincidental match as ordinary overlap.
The previous EPUB renderer also omitted explicit footnote semantics.

`python tests/browser_installed.py` retains the three-page fixture and
confirms the prior known continuation through the existing manual seam
control. A second installed scenario resizes Chromium and changes font
size and clipping on the same live paragraph. The first two recordings
observe [0, 10) and [7, 16). The output emits [0, 16) once with two source
witnesses, identifying [7, 10) from page two as omitted and page one's
output witness as the retained occurrence. Re-recording [7, 16) retains a
separate paragraph. The cached sibling stays outside the captured text.
The EPUB chapter paragraphs and the original-note link and target are checked.

On Windows 11 Chromium 156.0.8078.4, the generated chapter XHTML was rendered
with the exported CSS. The test checks visible quote text, quote border and
italic emphasis. This is an XHTML preview. A standalone EPUB reader was
not tested. The installed public Douban single-page test passed. A separate
public navigation probe found no available next-page control in its initial
state. Real-site pagination and authenticated readers remain open.

GitHub browser CI downloads the official W3C EPUBCheck 5.4.0 distribution,
verifies the pinned release SHA-256, and requires the JAR and actual EPUBCheck
execution. ZIP/XML, navigation and spine checks remain separate. Local
`npm run test:full` runs official EPUBCheck when COPYFREE_EPUBCHECK_JAR is set.

## P2-C complex structure and reader acceptance

| Structure | Evidence and output | Boundary |
| --- | --- | --- |
| Nested lists and ordered starts | Offline trees preserve hierarchy, item paragraphs, links and declared start | Optimum numbering across separately captured pages is unproven |
| Tables | Offline caption, header/body/footer, spans, cells and explicit line breaks | Browser geometry is retained separately; EPUB reflows |
| Image and figure | Captured PNGs, individual alt text, anchors and captions; ZIP and manifest references verified | No original file bytes; tainted, unloaded or oversized resources are audited |
| CSS generated text | Exact unescaped computed strings rebuild offline with a pseudo witness | Unresolved counters, complex expressions and markers remain evidence with audit |
| Quote and inline markup | Quote paragraphs, link anchors, ruby and emphasis retained | Unsupported block topology can still use the saved derived tree |

`python tests/browser_complex.py` uses a Chromium capture restored from v4
backup and verifies production offline preparation without fallback. The
baseline rejected nested document blocks. Once container selection was fixed,
the fixture exposed a second difference: capture had silently dropped a
table cell line break. It now checks identical block text, exact nested list
and table markup and unchanged original observations. The deep fixture tests
two image occurrences with separate alt text and one packaged bitmap.

The optional independent reader run uses official npm archives for EPUB.js
0.3.93 (BSD-2-Clause) and JSZip 3.10.1 (MIT or GPL-3.0-or-later). Set
COPYFREE_READER_BUNDLES to a directory containing their versioned .tgz files
and run the full suite. The fixture verifies their npm SHA-512 digests.
On Windows Chromium, EPUB.js directly opened the generated archives,
followed their TOC and footnote, and rendered nested lists, a fitting table,
Chinese quote text, ruby, an embedded image and a joined paragraph. This
does not exercise a desktop reader or authenticated website. The optional
renderer introduces no extension runtime or CI dependency.

## P3 limited release candidate

Windows 11, installed browsers in isolated headful profiles. The native
extension action opens the real popup; DevTools supplies the test user
gesture. Export and restore use the same extension document in a background
tab to avoid GUI popup focus loss. The browser implementations are Google
Chrome 158.0.8127.36 and Microsoft Edge 158.0.4370.33.

| Source and access | Browser | Recorded screens | Acceptance |
| --- | --- | ---: | --- |
| Standard Ebooks, public Alice chapter | Chrome | 3 | 4/3/3 fully visible paragraphs in ordered DOM, saved text, TXT and EPUB |
| Standard Ebooks, same public chapter | Edge | 3 | 4/4/3 fully visible paragraphs in ordered DOM, saved text, TXT and EPUB |
| Wikisource, public Alice chapter | Chrome | 3 | The attribute refusal is fixed; the third screen still fails strict paragraph comparison around a bracketed annotation |
| Douban public preview | Bundled Chromium | 1 | Installed capture and TXT/EPUB quote regression |
| Authenticated reader | — | — | NOT VERIFIED |

The public test compares fully visible paragraphs, with per-line geometry
and hit checks as an independent baseline. It normalizes HTML whitespace
and ignores the visually zero-width U+200B for comparison. It checks sampled
paragraph order in raw node values, saved page text, TXT and EPUB spine.
It also checks clipboard equality, restart with append, successful backup
restoration, exact saved observations, and equivalent re-export. This is
sampled paragraph verification across normally scrolled viewports, not a
full chapter comparison or a test of next-chapter links.

Run `python tests/browser_public_acceptance.py BROWSER_EXE standardebooks`
for each Windows browser. The fixture leaves private and public reading
artifacts in isolated temporary storage and prints counts on success.

The candidate package is produced from an explicit Git commit by
`python scripts/package_candidate.py COMMIT dist`. Runtime files are
allowlisted, with a manifest permission check, ZIP integrity check and
SHA-256 sidecar. `python tests/browser_upgrade.py BROWSER_EXE OLD_ZIP NEW_ZIP`
verifies a clean install, forward upgrade and rollback at the same path
and confirms the full recorded session across all three versions.

EPUB.js 0.3.93 with JSZip 3.10.1 is the independent EPUB engine used in the
optional full local reader run. It opens the archive, follows TOC and
cross-chapter links, and verifies images, quote, list, table, Ruby and
footnote rendering on synthetic exports. Desktop Calibre/Thorium and
mobile readers were not exercised.

## RC1 capture refusal investigation

The reported issue has visible Chinese text, one saved page, and a generic
abort message. The supplied attachment contains a description only. The
original site, screenshot and its diagnostic are unavailable, so its exact
failure code is unverified.

`python tests/browser_capture_rejection.py` reproduces the same generic
refusal on RC1 in a synthetic installed extension: 380 offscreen cached
elements spend the 360-style budget during eligibility probes. The test
now verifies the exact captured headings, Chinese paragraphs and UTF-16
ranges, TXT, EPUB paragraphs and emphasis. A 4097-character in-scope DOM
attribute then intentionally rejects the next capture with CF-ATTR. Exact
session JSON comparison proves the previous page, original observations
and manual classification survive. TXT/EPUB still export and a later normal
record succeeds. Diagnostics verify the original-observation failure flag
and contain only the prescribed redacted fields. The fixture also supports
COPYFREE_BROWSER_EXE for actual branded GUI runs.

The reviewed rejection families cover ambiguous marker selection, visible
text coverage, original/derived DOM depth and node budgets, text, CSS
dictionary/property/pseudo limits, attributes, geometry, page serialization
and audit event capacity. Image load, origin-clean and resource failures
have separate audited fallback behavior. Injection, empty capture, and
storage failure remain outside the truncated capture classification.
### Douban paragraph seams and single-token wrappers

`node tests/douban_paragraph_offsets.test.cjs` checks that a superscript shell
with an explicitly excluded, redacted leaf does not invalidate otherwise
contiguous word coordinates. A visible superscript still requires review.
The existing page, PID, offset, chapter, and manual-decision guards still apply.

`node tests/epub.test.cjs` and `python tests/browser_reader_pagination.py`
check single-token wrappers on a source paragraph and a source heading.
The EPUB projection requires a sole Douban `dfn[splited]` child containing a
plain `span.word` with matching UTF-16 length and a safe coordinate range.
Effective inline styles survive on a neutral span. Semantic attributes and
non-reader sources block the transformation. Chromium covers capture, v4
backup/restore, offline preparation, stitching, XHTML and navigation.
Neither rule changes the saved evidence or the format of existing backups.

### Douban decorative superscripts and paragraph layout

`node tests/rebuild.test.cjs` and `python tests/browser_reader_pagination.py`
exercise a split paragraph with a reader star and a formal superscript note
reference. Offline reconstruction requires the unique current-page marker,
the reader's content ancestry, adjacent UTF-16 word intervals, and the
pointer-style star image from the reader asset host. The superscript must be
attribute-free, with no pseudo content or observed shadow tree. Its only
child must be a redacted hidden/outside observation stub. Mixed wrappers,
unresolved content, missing styles and semantic attributes keep the superscript.
The derived audit identifies each approved omission and uncertain wrapper.

For a source paragraph reconstructed without saved container typography,
EPUB can restore center alignment and zero indent from its original root's
computed style. The saved container remains authoritative when present.

An offline comparison against an existing 51-page v4 backup reproduced 19
empty superscripts in 19 layout wrappers. All 19 pairs were removed on
re-export, with 18 joins retained and identical chapter text sequences.
Chapter one XHTML matched byte for byte. EPUB.js 0.3.93 confirmed that two
paragraphs regained their computed 700 weight, center alignment and zero
indent while 23 existing centered elements retained their styles. This
comparison used saved evidence. Numbered subsection classification and
quote-versus-heading semantics remain open.
