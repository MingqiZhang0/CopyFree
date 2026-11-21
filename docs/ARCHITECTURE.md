# Architecture and invariants (as shipped in v1.10)

## Data flow

```text
popup.html + popup.js
  | manual capture on active accessible http(s) tab
  v
chrome.scripting.executeScript -> captureStructuredPage('screen-strict')
  | accessible current-frame content; selected visible reading subtree
  | blocks + contentTree + styles + geometry + image evidence + audit
  v
popup.js append page in chrome.storage.local
  | session version 4; optional JSON backup (session-backup.js)
  | styles compression via evidence-codec.js
  v
stitch.js: non-destructive page-boundary decisions, manual overrides
  v
epub.js: strict escaped XHTML, safe supported semantics, manifest/spine/nav
  + TXT (plain text) + JSON evidence audit exports
```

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

- Up to 300 pages / 400,000 captured characters per session.
- ~7 MiB local stored JSON safe size per session.
- Capture ceilings: 3,500 elements, 160,000 inspected characters, 360 distinct computed CSS styles, ~2.8 MB structure evidence per page, max 6 embedded images / ~1.2 MB total PNG.
- Verify actual constant definitions before changing any budget; warn or abort explicitly, never silently truncate source text.

## Evidence fidelity and export semantics

A computed CSS value is browser-resolved presentation data, not proof of publisher-specified source style. DOM nodes expose current rendering structure, not a guaranteed original EPUB tree. `contentTree` plus deduplicated `styles` is the evidence layer; classified document blocks are an interpretation layer; EPUB is a *safe subset* output layer. Preserve all three separately. JSON backups may contain copyrighted text, page URLs, images and attributes: do not upload them without user permission.

## Technical boundaries

The extension is intentionally not a page-turner, crawler or DRM bypass. Opaque frames, closed shadow DOM, unread pages and image/canvas text without accessible text nodes can be unobservable. `getComputedStyle()` and geometric ranges have limits around occlusion, transforms and pseudo-elements. Unsupported or uncertain structures should produce audit events rather than be asserted as successfully recovered.

## External references (ideas, not vendored code)

- WebToEpub: site-adapter architecture.
- Mozilla Readability / Defuddle: DOM analysis and extraction decisions.
- Pandoc: intermediate document representation vs output format.
- W3C EPUB 3.3 and EPUBCheck: semantic conformance vs ad hoc ZIP integrity.

Do not copy third-party source without license review; there is no explicit license attached to CopyFree in this handoff.
