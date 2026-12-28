# Implementation status

M0 through M6 Portability are implemented. **Not signed off for local release.** First-use sessions and performance acceptance remain open. Sync is disabled.

## Roadmap evidence

| Backlog | Implemented and checked | Remaining work |
| --- | --- | --- |
| T01 | Strict TypeScript, React, Vite, Tailwind, ESLint, Vitest, Playwright, static build and direct /capture test | Verify fallback on chosen deployment host |
| T02 | Empty workspace, local Geist, local Hugeicons and Phosphor icons, moving grid, floating controls, layered keyboard shortcuts and five scripted visual states at three sizes | Broader accessibility review and full reference scenes |
| T03 | Graph records, transforms, intents, fake adapter, reversible changes and CI import guard | Broader adapter parity cases |
| T04 | Dexie root creation, migration, revision checks, transactional rollback, retry, conflict copy, draft and capture receipts, rescue JSON and ZIP recovery | Mixed-record merge and resume reconciliation |
| T05 | Five measured runs after warm-up per seed 42 media size and layout, isolated profiles, capture, search, cold open and memory recovery | Physical presentation, controlled reference hardware and concurrent job measurements |
| T06 | Controlled React Flow adapter, animation-frame previews, spatial card and curve queries, offscreen crossing tests, selection pinning, reversible drag, group totals and culling comparison | Profile dense zoom and refine low-zoom summaries |
| T07 | One live editor, static previews, rich text and labels, paste checks, autosave, synthetic IME and pointer-pan focus tests | Native IME and assistive technology sessions |
| T08 | Browser regression tests, screenshots, write/reload trace, Small and Medium text baselines | Repeat corrected gestures on a reference machine, profile dense navigation |

## Working features

- The moving dots keep their corrected color on a solid charcoal canvas. Cards have a translucent glass finish with thin borders.

- Serendipity suggests up to three placed cards across canvases without AI or network requests. Hold S over a card or choose Serendipity from its toolbar. Shuffle, visit an original or combine two cards in a new thought with two connections.

- The app is named **dumpis** in the browser tab and project metadata. The canvas stays unbranded. The sidebar and move dialog call notes outside any group **Ungrouped notes**. Existing local workspaces remain available on the same browser origin.

- M6: daily snapshots, seven retained per workspace, preview and rollback, JSON without binaries, Markdown with original attachments, PNG and self-contained SVG. Use **Backup and restore → Export ZIP** for a restorable backup.

- M5: drag guides with Alt bypass, selection-only Flow, Tree and Grid, session camera history, a persistent minimap toggle, hold-Z overview with pointer return, blur cancellation and stable detail bands.

- Double-click to write, select and move, horizontal resize, Shift marquee, multi-delete, undo/redo, pan, zoom, fit and reload with durable world coordinates, camera and formatting.
- Headings, emphasis, strike, inline code, links, bullets and checklists. **New note** is the only text creation tool; existing text labels remain editable. Group labels sit just above the main note. Drag a handle to connect or branch. Curves have balanced bends, and arrowheads shrink for short connections. Click the curve for label and direction controls.
- The bottom-left sidebar keeps navigation and Ideas separate from the canvas toolbar. Paste a web link or image on the canvas, choose a file, or attach or paste an image while editing a note. Move an image into a new or existing note and back to the canvas, change its caption and width, undo or redo, and reopen the original without duplicating the asset. Double-click to view the original.
- Imports use a cancellable worker, transactional attachment writes, lazy previews, bounded concurrent decoding and idle eviction. Unreferenced managed files are collected at a safe startup, never during another cooperating tab's undo session.
- Create, rename, reorder and dissolve groups. Drag cards onto sidebar groups, choose a main idea, override a card color and reset it to automatic coloring. Main cards default to blue and checklist notes to yellow. Images can be removed and restored with undo while editing. Single-click to frame; double-click to focus.
- Move a selection into a named subcanvas. Portals show direct item counts. Connections follow the visible portal while retaining their actual endpoints. Return by breadcrumb or Esc, or unpack a portal. Parent cameras and focus survive reload.
- Indexed local search across canvas levels and Unplaced, with matching captions, inline link targets, connection labels and group names.
- Quick Capture from the workspace or `/capture`, with `#` suggestions, a durable text, image and destination draft, duplicate submission protection and placement of saved captures from Unplaced. A missing target keeps the draft and offers Unplaced.
- Offline startup for both routes after production cache readiness. The sidebar and command palette open **Backup and restore**. Export ZIP, preview counts, restore into a separate workspace and return to the previous workspace.

## Verification

Apple M1, Node 24.22.3: formatting, strict TypeScript, ESLint, import guard and production build passed. All 104 unit/component and 37 Chromium tests passed. The four recovery and portability tests also passed in each of Firefox and WebKit. Vite warns about a react-compiler-runtime directive and chunk size. The main JS is about 515 kB before compression; the separate ELK worker adds about 1.46 MB to offline precaching. Production dependency audit: zero reported vulnerabilities. Previous [validation](validation/local-validation-report.md) and [screens](screens) are historical; current screenshot checks used an isolated preview.

All three layouts preserved outside positions and selection center, undid in one step and survived redo plus reload. All eight media scenarios exercised drag cancellation and overview during a two-card Flow job. The [diagnostic results](performance/benchmark-results.md) are not a full performance gate.

M6 offline checks recovered a deleted original from a local snapshot, compared its ZIP bytes and returned to the newer workspace. Chromium decoded PNG and SVG outside the app. macOS Quick Look rendered both, `sips` read the PNGs, `jq` parsed the JSON and `unzip -t` verified the Markdown ZIP. The extracted Markdown linked to the correct attachment. Production dialog checks used isolated profiles at 1882 × 836, 1440 × 900 and 1024 × 768.

| Release check | Result | Evidence or remaining work |
| --- | --- | --- |
| R1 · Journey | PASS | Chromium 161, Firefox 162 and WebKit 27.2: two connected notes, pasted image, main color, second group, focus return, targeted capture, offline restart, “warmer” search, ZIP restore to a fresh profile and rollback. The test image is a generated PNG, not a real radio photograph. |
| R2 · Visuals | PASS | Inspected the five scripted states at 1882 × 836, 1440 × 900 and 1024 × 768. Save remained visible. Fixtures are less populated than the reference artwork. |
| R3 · Input | PARTIAL | Keyboard command navigation, layered Esc, synthetic composition, focus, reduced motion and menu alternatives exercised. Native IME and assistive technology sessions still needed. |
| R4 · Offline | PASS | Chromium reopened both routes offline with HTTP caching bypassed, saved a note and image, retrieved the original and placed a capture in Inbox. Failed installation did not signal readiness. No unexpected requests in the test. |
| R5 · Conflicts | PASS | Two-tab edit copies, retry after quota failure, duplicate ID replay, stale group fallback, capture receipt failure and concurrent Inbox placement covered. |
| R6 · Recovery | PASS | Exported and restored graph compared including IDs, coordinates, links, groups and colors. Original image bytes matched. Invalid archives, interrupted transactions and stale writes rejected without switching workspaces. |
| R7 · Usability | NOT TESTED | Five independent first-time users are required. Automated journeys do not count. |
| R8 · Performance | PARTIAL | M6: Small spread and dense and Medium spread each passed 5/5. Larger spread and Medium or larger dense cases missed targets. First capture exceeded one second on Extreme. See [measurements and caveats](performance/benchmark-results.md). |
| R9 · Integrity | PARTIAL | Checked culling, single editor, curve crossings, image cancellation and retained memory. Cancelling a Medium import preserved selection. A separate restore preserved 525 cards, 700 edges and 51 originals including the unsent draft. Temporary overview is available. Adapter swap remains unverified. |

Reproduce the recovery journeys after `bun run build` with `bunx playwright install chromium firefox webkit`, then `bun run e2e --browser=all recovery.spec.ts`. On this Mac, Firefox needed private application directories: `MOZ_APP_DATA="$(mktemp -d)" MOZ_LOCAL_APP_DATA="$(mktemp -d)" bun run e2e --browser=firefox recovery.spec.ts`. The WebKit private profile rejected Blob writes. With the binary storage fallback enabled, both recovery tests passed.

## Next work in dependency order

1. **Performance** Isolate frame costs on a controlled 60 Hz device, tune DOM/SVG and repeat the spread gate. Keep dense capacity results separate.
2. **Release evidence** Run five first-use sessions and complete native input and device checks. At least four participants must create a first note within ten seconds and recover an earlier idea unaided.
3. **M7** Optional sync requires a separate provider and privacy decision after local acceptance. No second renderer or cloud service is enabled.

## Known limits

The app loads workspace graph records eagerly, including inactive canvas text. Spatial mounting and image decoding are scoped to the current scene. Search returns up to 80 content hits, not a paginated list. The benchmark measures Chromium warm queries and cold-open proxies, not cross-engine performance.

Graph changes in another tab trigger a reload prompt. Simultaneous edits to the same note can be preserved as a copy. Complex conflicts may require rescue export. Rescue JSON excludes image bytes. A forced process kill can interrupt pending saves. Undo is session-only. Local snapshots share browser storage with the notebook and can fail under quota pressure. Backup ZIP version 1 is unencrypted and limited to 256 MiB, 32 MiB per JSON entry and 10,000 originals. Save external backups before clearing browser data.
