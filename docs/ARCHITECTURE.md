# Architecture and invariants

## Data flow

```text
popup.html + popup.js
  | manual capture on active accessible http(s) tab
  v
chrome.scripting.executeScript -> captureStructuredPage('screen-strict')
  | top document only; selected visible reading subtree
  | blocks + contentTree + styles + geometry + image evidence + audit
  v
popup.js append page in extension-origin IndexedDB
  | session version 4; optional JSON backup (session-backup.js)
  | styles compression via evidence-codec.js
  v
stitch.js: output-only pagination decisions, then page-boundary decisions
  v
epub.js: strict escaped XHTML, safe supported semantics, manifest/spine/nav
  + TXT (plain text) + JSON evidence audit exports
```

Reading output can exclude an explicitly marked edge page number, a marked
running header or footer corroborated by a distinct neighboring capture, or
standalone media explicitly marked both hidden to accessibility and decorative.
Links, anchors, and manually classified structures are protected from automatic
exclusion. The existing block review can exclude a block from TXT and EPUB and
restore it to automatic classification. The audit identifies excluded page and
block indices and source witnesses. After an exclusion exposes a new boundary,
joining requires the same live source range evidence or a manual seam decision.
The XHTML renderer unwraps attribute-free spans with no exported style
and converts full-paragraph layout wrappers to ordinary phrasing content.
EPUB projects a block's observed container weight, falling back to the
content-tree root when offline reconstruction supplies only a tree. It
compares inline weights with the XHTML cascade, including bold semantic
elements, so a child can restore normal weight inside a bold paragraph.
The projection uses finite numeric CSS weights from 1 through 1000 and
leaves dominant font weight out of the block-wide decision.
For the observed Douban reader layout, a same-book header link inside
`.page.curr-page > .hd`, sequential footer numbers, and standalone SVGs
inside the known annotation overlay provide distinct output evidence.
The observed standalone `.annotation-counter-layer` directly under
`.page.curr-page` is filtered in the reading output only when every visible
badge is a numeric `a.annotation-counter` with layout attributes only.
The audit records the original block and badge count. Mixed or uncertain
layers, footnote references, and manual classifications stay in the output.
A `dfn[splited]`
wrapper must contain the reader's source-marked offset and length fragments.

## File map

| File | Responsibility | Major risk |
| --- | --- | --- |
| `manifest.json` | MV3, minimal permissions | Permission creep |
| `capture-structure.js` | DOM text/structure/CSS/geometry/links/media and evidence budgets | Missed visible nodes, frame selection, CSS generated content, resource failures |
| `extract.js` | Historical/compatibility extraction | Accidental divergent behavior if independently modified |
| `popup.js` | UI, recording, session key, local save/rollback, export | Data loss, duplicate pages, stale metadata, unsafe import flow |
| `stitch.js` | Adjacent-page join decisions | False paragraph joins, loss of repeated text |
| `session-backup.js` | Session normalization, v2/v3/v4 JSON import | Lossy migration, malformed inputs |
| `evidence-codec.js` | CSS dictionary gzip packing/restoration | Corrupt evidence, browser API compatibility |
| `epub.js` | Safe XHTML and EPUB generation | XHTML spec failures, inaccessible anchors/media, semantic loss |

## Current explicit budgets

- Up to 300 pages per session, with browser-managed IndexedDB storage capacity.
- Capture ceilings: 3,500 elements, 160,000 inspected characters, 360 distinct computed CSS styles, ~2.8 MB structure evidence per page, max 6 embedded images / ~1.2 MB total PNG.
- Verify actual constant definitions before changing any budget; warn or abort explicitly, never silently truncate source text.

## Evidence fidelity and export semantics

A computed CSS value is browser-resolved presentation data, not proof of publisher-specified source style. DOM nodes expose current rendering structure, not a guaranteed original EPUB tree. `contentTree` plus deduplicated `styles` is the evidence layer; classified document blocks are an interpretation layer; EPUB is a *safe subset* output layer. Preserve all three separately. JSON backups may contain copyrighted text, page URLs, images and attributes: do not upload them without user permission.

## Technical boundaries

P1-A requests injection only in frame 0. A child frame's local viewport cannot
establish exposure through its embedding element, ancestor scrollports or overlays.
Frame 0, source URL, region method/path/rectangles, and the existing DOM paths
and rectangles remain local provenance. A supported reader marker must be unique
among eligible on-screen markers. If markers exist and none or several qualify,
recording aborts. Generic roots prefer semantic containers over class selectors,
with an audit event for multiple disjoint candidates.

Text uses Range rectangles against the viewport and per-axis ancestor
scrollports, including assigned-slot ancestry. Rectangles crossing a clip edge
go through code-point sampling. Explicit CSS hiding and geometry exclusion are
kept distinct from paint uncertainty. A simple opaque positioned cover can exclude
sampled text. Other hit-test conflicts retain geometrically eligible text and
emit a bounded review event. Optional text-leaf evidence carries the effective
clip rectangle and uncertainty or exclusions when relevant. Page counts describe
examined text nodes, not total source coverage. Older backups omit the optional
fields and import through the same formats.

The maintenance panel's current-page diagnostic performs a manual capture in memory and
displays a separate allowlisted summary. Only a subsequent download click writes
that summary to disk. It contains no source text, node paths, event details,
URLs, attributes, CSS values, resource payloads, or session fingerprints.

The extension is intentionally not a page-turner, crawler or DRM bypass. Opaque frames, closed shadow DOM, unread pages and image/canvas text without accessible text nodes can be unobservable. `getComputedStyle()` and geometric ranges have limits around occlusion, transforms and pseudo-elements. Unsupported or uncertain structures should produce audit events rather than be asserted as successfully recovered.

## External references (ideas, not vendored code)

- WebToEpub: site-adapter architecture.
- Mozilla Readability / Defuddle: DOM analysis and extraction decisions.
- Pandoc: intermediate document representation vs output format.
- W3C EPUB 3.3 and EPUBCheck: semantic conformance vs ad hoc ZIP integrity.

Do not copy third-party source without license review; there is no explicit license attached to CopyFree in this handoff.

## P1-B popup and evidence

The default popup displays the saved-page count and four operations. Possible
repeat captures and numbering gaps are recorded in the page's review warnings
and the requested capture is appended. This preserves repeated source text and
lets maintenance inspect warnings after the fact. A local storage failure
rolls back the pending append.

With the action popup open, inspect the popup and run
`CopyFreeOpenMaintenance()` in its DevTools console. This reveals the
existing diagnostic, metadata, undo, clear and manual review
controls for that popup instance. All of these operations use the active
session and its existing validation.

Visible DOM text leaves can carry an optional zero-based `composedIndex`
from the immediate traversal parent, including assigned slot nodes. The index
counts all children encountered in that traversal, including ones omitted
from the resulting evidence tree. CSS-generated leaves have their own source
markers. Unresolved computed pseudo-element expressions retain a CSS
dictionary reference and an audit event. Their rendered glyphs and rectangles
remain unknown. Oversized expressions abort capture before storage. Both
changes fit the v4 format. Existing v2/v3/v4 records retain their evidence.

## P1-C public-preview quotation

Within the existing Douban hostname scope, a paragraph with both the
`paragraph` and `quote` class tokens is classified as a quotation before
typography scoring and after explicit heading and blockquote handling.
The block records the reader-class inference with medium confidence.
The captured text, source attributes and content tree continue through
session v4 unchanged. The existing EPUB quote renderer emits a blockquote.

## P1-C transactional local storage

The popup reads session metadata and ordered page records from extension-origin
IndexedDB. Each append writes one page and one header in a strict-durability
transaction. In-place review changes write the affected page. Replacing or
clearing a session is transactional. Revision checks reject stale popup
writes. Pages are not serialized or recompressed as part of the append.
The popup currently loads the full record on open and export.

The former local-storage value is a lazy migration source. IndexedDB becomes
authoritative at the first successful commit. Best-effort removal of the
legacy value follows the commit. An empty header prevents a retained legacy
value from reappearing after clear. No new permission is required.

The portable archive remains v4 JSON, and v2/v3 import remains supported.
Export uses compact JSON and retains the existing per-page validation.
Aggregate text and JSON size limits inherited from chrome.storage.local are
removed. The 300-page count and bounded per-page capture remain. Backup and
import use in-memory JSON, so browser string and available heap limits still
apply. An import is validated before its transaction starts.

The frame audit uses top-document host bounds and reports simple clipping or
opaque cover where detectable. Frame contents remain excluded, including
same-origin descendants. Visual quoted CSS content before an accessibility
alternative is emitted once, with the computed expression retained in evidence.

The collapsed backup and restore section is available directly in the popup.

## P1-C immutable original observations

Previously, visibleText selected glyphs before serialize built a text leaf,
and block rawText copied textOf(tree). Neither stored the browser's original
text node. The collector now builds originalEvidence v1 before semantic
collection. Ordered rows carry original node values, raw allowed attribute
pairs, exact client rectangles, runtime CSS dictionary references, and
computed pseudo-element expressions. Composed parent/index and native
sibling index are separate. Slotted nodes also retain their light parent path.
UTF-16 ranges on text rows identify the substrings the visibility sampler
retained. TXT and EPUB continue to use the derived blocks.

The snapshot is scoped to the selected reading root in the top document.
A partially eligible text node retains its entire value. Excluded branches
and text with no eligible glyphs are represented by reason codes without the
excluded payload. Whitespace nodes encountered in eligible branches can be
retained without text ranges. The traversal represents document elements and
text, excluding comments and other non-reading node types. Attribute omission
names identify the sensitive/non-reading attribute policy. Closed Shadow DOM,
inaccessible frames and generated glyphs unavailable through CSSOM remain
unobserved. CSS values and geometry are runtime observations, with the existing
sampling uncertainty; they do not assert original HTML source or final paint.
Resource limits cancel the whole capture when original rows exceed bounds.

IndexedDB keeps the existing records and transaction model. The original
rows and referenced page CSS are frozen when loaded or committed. Normal
updates reject replacement of original observations. Explicit backup recovery
remains an atomic session replacement. v4 gains an optional strictly validated
originalEvidence field; imports and loads without it mark the page
historical-derived. No historical snapshot is reconstructed from blocks.

## Offline reconstruction and coverage accounting

The selected root bounds the original observation contract. Runtime payload
and browser-derived visibility ranges are stored together as separate fields.
The audit counts retained and uncertain rows, and groups exclusion stubs by
rule. A stub represents an excluded branch root, not its descendant count.
The counts cannot describe unseen descendants, inaccessible shadow/frame
internals, or original publisher markup. When an overflow-visible wrapper has
a zero-size box, traversal still evaluates its descendants independently.

Rebuild consumes only original rows, style dictionaries and reader identity.
It reconstructs supported blocks and inline trees from UTF-16 range slices.
A witness identifies each contributing raw node and range. Stitch retains
witnesses by source page, and the export audit exposes the mapping in output
block order. Rebuilt clipping flags alone do not authorize a seam join.
Existing matching paragraph IDs and explicit seam overrides still apply.

The popup prepares rebuilt pages on copy and export without a page request.
It adopts the result only with an exact block text/order match and compatible
structure. It reapplies matching recorded user overrides. Unsupported or
divergent pages retain their saved derived representation and emit a reason
in the export audit and a count in the operation status. The standalone
analyzer can run with all saved semantic blocks removed. Images, generated
content and nested document blocks still require their existing derived path.
IndexedDB now protects evidence properties themselves and uses a separate
revision snapshot of committed page references when checking normal updates.

## P2-A installed-browser contract

Development browser tests use Playwright's full bundled Chromium and an
isolated persistent profile. Chromium's extension toolbar action opens the
original MV3 popup and grants activeTab to the selected fixture tab. The tests
invoke original popup controls with a DevTools user gesture. File operations
use the same extension document in a background tab to avoid browser-chrome
focus closing the action popup. These operations use the browser's actual
scripting, extension-origin IndexedDB, clipboard and download implementation.

A matching paragraph identifier can coexist with overlapping viewport text.
When the first portion of the upcoming text matches a suffix of the previous
portion, an automatic join is deferred and audited. Both observations and
their full output text remain present as separate paragraphs. A user-confirmed
seam override keeps precedence.

## P2-B cross-page source ranges

New text observations have an optional random live-node identifier from a
WeakMap in the isolated document world. The identifier survives another
manual capture of the same DOM node. It does not establish identity across
navigation, node replacement, or browser restart. Legacy pages have no such
field and remain valid v2/v3/v4 data.

A proven seam requires the same URL, same live node and entire saved node
value, and two exact forward UTF-16 observations from the stored ranges.
Explicit source conflicts block proof. A contiguous range joins directly.
A partial forward overlap can emit the shared range once while recording both
page/node intervals in the audit and limiting the second output witness to
its emitted range. Fully repeated captures remain separate. A repeat whose
previous output witness cannot account for the whole overlap also remains
separate. No source text or IndexedDB record is edited during export.

Short matches and matches composed mainly of punctuation or whitespace are
weak text similarities. A reused paragraph ID alone cannot authorize a join
for new captures. Historical pages retain their prior behavior, and a manual
seam decision still takes precedence. Explicit footnote targets are emitted
with their anchor inside an EPUB footnote aside. Explicit note references are
typed when the internal link resolves.

## P2-C structured reconstruction

Offline reconstruction treats each list item and table as a container for
its descendants. Nested items and cell paragraphs are not emitted again as
top-level blocks. Caption and table rows use the same text projection as
capture and EPUB. Empty table cells and line breaks survive capture.
Top-level ordered lists get their declared start from the saved ancestor;
nested list starts come from their own attributes.

Exact, unescaped computed before/after strings can be reconstructed with a
source node, style ID and pseudo-element witness. Unresolved expressions use
the audited capture-time fallback. EPUB uses native list markers; custom
marker styles and expressions remain evidence, with a fallback audit when
they were observed. Ordinary list numbering does not become inline text.

Image bytes in contentTree are derived PNG pixels. An HTML image may be
downsampled to a 1600 px edge before encoding. Captured attributes and
rectangles preserve placement evidence. Original container bytes and EXIF
are not recovered. EPUB reuses identical payloads without combining their
occurrences, declares bitmap width and height from the PNG header, and uses
responsive sizing on inline and block images. Incomplete or inaccessible
media remain explicitly audited; originalEvidence alone cannot reconstruct
the saved PNG.

## P3 release scope and safety

The runtime manifest grants activeTab, scripting, clipboardWrite and storage.
Capture is top-frame, initiated by the action popup, with no background
worker or persistent host permission. Text, CSS evidence and media are
stored in the installation's local IndexedDB. Export uses local downloads
and JSON restoration validates evidence before replacing the active
session in a transaction. EPUB only emits its supported XHTML and checked
links; image evidence is bounded encoded PNG rather than original files.

The source attribute cap is 4096 characters, with the existing page-level
budget still enforced. Wikisource exposed an intact 4095-character data-mw
attribute that triggered a safe refusal under the previous 2048 limit.
Accepted values are preserved in full in both observation and backup paths.
An unpacked upgrade keeps the same installation path and browser profile
to preserve extension identity. See the installation guidance for JSON
backup before changing either one.

## Capture eligibility and rejection diagnostics

Visibility, root selection and layout probes read computed style without
registering CSS evidence. The dictionary is populated when storing an
eligible observation, serializing its block, or explicitly preserving
its source ancestry. Typography inference uses captured text nodes and
their visible strings. Off-viewport cached elements can still leave
exclusion rows but do not consume the page's style dictionary.

The hard failure set records audit error codes independently of the bounded
event detail list. Exhausting the event list is an explicit failure. The
popup maps the first known failure to a short code and a fixed explanation
before packing CSS or opening any write transaction. The in-memory
developer diagnostic exposes reason codes, numeric limits and counters
including evidence JSON length in UTF-16 units, excluding the diagnostic
summary itself. It keeps audit details, text, CSS values and URLs out of the
diagnostic export.
