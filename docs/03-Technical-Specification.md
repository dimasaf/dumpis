# Technical Specification · Local-first web canvas

**Revision 2 · December 23, 2026** | [PRD](01-PRD.md) · [Design system](02-Design-System.md) · [Roadmap](04-Development-Roadmap.md)

**Decision.** Ship Option A, React Flow with DOM cards and SVG edges. Keep the graph, camera math, geometry, interaction rules and storage independent of the renderer. Option B can move drawing to Canvas 2D in stages while retaining the DOM editor and controls. Start measuring at M1. All performance figures below are proposed acceptance targets awaiting measurement.

## 1. Runtime and ownership

Build a React + TypeScript SPA with Vite. Serve over HTTPS on a stable origin, with a shell fallback for `/capture`. Vercel is one hosting option. The local release works without accounts, note APIs or content uploads.

| Boundary | Owns |
|---|---|
| app / ui | Routing, recovery, contextual shortcuts and floating panels. Use Tailwind CSS, local Geist, Phosphor Icons and Motion. Keep all five screens free of branding. |
| domain | Plain records, graph invariants, commands and inverses, theme resolution and search documents |
| geometry | Screen transforms, world bounds, R-tree, snap queries, Bézier paths, visibility and detail thresholds |
| interaction | Selection, pointer intent, drag previews, camera history, focus and portal navigation |
| renderers/react-flow | All `@xyflow/react` imports, event translation, controlled viewport, custom DOM cards and SVG edges |
| editor | One Tiptap instance, document validation, clipboard conversion, selection and IME state |
| state / storage | Zustand slices for ephemeral UI and a normalized active projection. Dexie over IndexedDB for durable records, transactions, migrations and snapshots |
| workers | ELK.js layout, image derivatives, search index and large exports |
| sync | Optional future adapter behind the local repository. Local operations stay available with sync off. |

### Renderer contract

The controller produces a view for the current canvas. The adapter reports gestures and measured sizes. Only the controller can commit commands. Use dependency checks in CI to reject React Flow imports outside its adapter and UI imports in domain or geometry. Example boundary types follow.

```ts
type Point = { x: number, y: number }
type Camera = { tx: number, ty: number, zoom: number }
type Box = Point & { width: number, height: number }
type Detail = 'full' | 'summary' | 'title' | 'block' | 'groups'
type CardView = { id: string, box: Box, detail: Detail, rev: number,
  text: string, fill: string, assetIds: readonly string[] }
type LineView = { id: string, bezier: readonly [Point, Point, Point, Point],
  direction: Direction, label?: string }
type Scene = { camera: Camera, cards: readonly CardView[],
  lines: readonly LineView[], selected: ReadonlySet<string>, editingId?: string }
type Intent =
  | { kind: 'camera', camera: Camera }
  | { kind: 'drag', id: string, at: Point, phase: 'start' | 'move' | 'end' | 'cancel' }
  | { kind: 'measure', id: string, height: number, rev: number }
  | { kind: 'edit', id: string }
  | { kind: 'connect', from: string, side: Side, at: Point, to?: string }
interface Renderer {
  mount(host: HTMLElement, emit: (event: Intent) => void): void
  present(scene: Scene): void
  dispose(): void
}
```

Use container-relative CSS pixels. For each axis, `screen = world × zoom + translation`. Subtract the container origin before inversion. Zoom around the pointer by holding its world point fixed. Keep device pixel ratio confined to raster backing stores. Reuse unchanged view objects. The illustrative types can grow to cover remaining gestures and content without introducing renderer types.

**Adapter A.** Map stable IDs to React Flow nodes and handles. Convert position changes into drag previews and a single final command. Map viewport events to the shared camera, ignoring echoed updates. A React Flow remove event never deletes a culled item. Memoize cards, edges, callbacks and configuration. Subscribe sidebar and toolbar to small selectors instead of the entire graph.

**Adapter B.** Reuse the same scene and commands. Draw static geometry in Canvas 2D, positioned beneath a DOM layer for rich text, controls, keyboard access and active selection. Suppress the static copy of the edited card. Maintain accessible names, searchable navigation, focus restoration and keyboard equivalents for drag actions. Run shared tests for transforms, labels, hit targets, saved data, undo and focus before enabling any replacement.

## 2. Durable model

Use stable UUIDs, UTC timestamps and per-record revisions. Scope content keys by workspace ID and entity ID. Keep the physical Dexie schema version separate from the archive version. Renderer state, object URLs and derived indexes never enter the archive.

| Store | Principal fields | Lookup |
|---|---|---|
| workspaces | id, rootCanvasId, schemaVersion, createdAt, updatedAt | updatedAt |
| canvases | parentPortalId or null, name, viewport | parentPortalId |
| groups | canvasId, name, palette, mainNodeId or null, order | canvasId + order |
| nodes | canvasId, optional groupId, world x/y, width, optional colorOverride, payload | canvasId, groupId |
| edges | canvasId, sourceId, targetId, sourceSide, targetSide, direction, label | canvasId, both endpoint IDs |
| assets | original Blob, MIME, bytes, width, height, alt | workspaceId |
| inbox / captures | payload, createdAt, captureId, resulting item ID | unique workspaceId + captureId in capture ledger |
| settings | activeWorkspaceId, lastCanvasId, sidebar, minimap, draft | profile |
| snapshots | createdAt, manifest, assetIds | workspaceId + createdAt |

```ts
type Side = 'left' | 'right' | 'top' | 'bottom'
type Direction = 'forward' | 'both' | 'none'
type Payload =
  | { kind: 'note', doc: JSONContent }
  | { kind: 'text', value: string }
  | { kind: 'image', assetId: string, caption: string, ratio: number }
  | { kind: 'link', url: string, title?: string, thumbnailId?: string }
  | { kind: 'portal', childCanvasId: string, title: string }
```

Use Tiptap JSONContent within the editor codec. Embed asset IDs in image nodes. Cache measured height by ID, content revision, font and width. Use stable world bounds when switching detail levels. Rebuild transient card bounds, adjacency, search and image caches from durable data.

## 3. Commands and interaction rules

- Each workspace has one root. Each child canvas has one parent portal. Reject hierarchy cycles. Ordinary note connections may form cycles. A node belongs to at most one group on its canvas. The main node must belong to that group. Clear its role if it leaves and offer Set as main. Apply manual color first, group palette for the main idea next, then Graphite.
- Double-click empty space to create and edit. Ignore controls and existing content. Drag a connector to blank space to create an edge and note in one undo step. Cancel an untouched branch to remove both. Edges may cross groups. Deleting a node removes incident edges atomically. Dissolving a group preserves its contents.
- Move to subcanvas places a portal at the selection center and preserves relative offsets. Move complete groups intact. For a partial group, detach moved members and keep the portal in the source group when unambiguous. Transfer the main role to that portal if necessary. Mixed selections create an ungrouped portal.
- Preserve original endpoints. At the nearest common ancestor, project each hidden endpoint onto its visible portal. Recompute edge canvasId on moves. Unpack restores endpoint visibility without duplicating edges. Require unpacking before deleting a populated portal.
- During drag, query neighbors within `6 / zoom` world units for snapping. Prioritize edges, centers, then equal spacing. Alt bypasses snapping. Commit once on release. Auto Tidy uses measured selection dimensions. Flow runs left to right, Tree roots at the main idea and computes a temporary spanning tree, Grid sorts top to bottom then left to right. Keep original edges, selection center and unselected positions. Apply one undoable result.
- Save the pre-click camera once. A second click on the same group isolates it. Esc restores the previous view. Preserve the parent view through nested portals. Hold Z to fit all and release to restore scale at the pointer. Cancel overview on window blur.
- Index plain text, captions, groups, edge labels and link targets locally. Open the result path and clear filters hiding it. Show cached link metadata or the domain when offline. Avoid automatic third-party requests.
- Share the repository and draft between the app and `/capture`. Shortcuts operate in the active page and defer to IME composition. Untargeted captures enter Inbox without coordinates. A valid group places a node using a spiral search starting to the right with a 24 px margin. If the target disappears, retain the draft and offer Inbox. Commit the capture ledger entry with the write. PlaceInboxItem inserts the node and removes its Inbox record atomically.

## 4. Performance strategy

### Keep work proportional to what the user sees

1. Load the active canvas geometry and compact summaries first. Load note bodies and image data on demand. Keep inactive subcanvases behind portals. Use a repeating CSS grid or a viewport-sized drawing surface for dots.
2. Benchmark React Flow with `onlyRenderVisibleElements` off and on. Compare a third variant using shared R-tree queries if needed. Use one culling authority per run. For custom culling, start with 160 CSS px overscan converted to world units. Pin edited, dragged and keyboard-focused items. Keep curves crossing the viewport even if both endpoints are offscreen, using curve bounds and lightweight endpoint geometry. Verify clipping and focus before adopting a variant.
3. Maintain an R-tree of measured world bounds for hit tests, selection, snapping and placement. Update changed entries incrementally. Query candidates and then check exact geometry. Use adjacency lists to recompute only affected connections during drag. Batch transient updates once per animation frame. Avoid graph-wide writes or sorting during pan.
4. Render inactive notes as static previews. Mount a single editor for the active note. Preserve composition and caret through viewport changes. While moving, simplify expensive shadows, blur and edge labels if traces show high paint cost. Restore full detail on settle.
5. Use discrete zoom bands. Keep the selected editor legible and promote to editing scale on entry. Add hysteresis if frequent threshold crossings cause churn.

| Zoom | Visible scene |
|---|---|
| ≥100% | Full content for visible cards |
| 60% to <100% | Compact summary and sized image |
| 30% to <60% | First line and thumbnail |
| 10% to <30% | Color blocks and simplified connectors |
| <10% | Group labels, aggregate connections and a summary of ungrouped content |

At fit-all, culling alone may leave every item visible. Build group summaries incrementally and render the aggregate scene without mounting every underlying card. Keep exact relationships in the graph.

### Images and background work

Keep the original Blob for full-screen inspection and export. Generate aspect-preserving derivatives with long edges of 128, 512 and 1024 px, skipping upscaling. Pick the smallest adequate tier for displayed size and pixel density. Use placeholders at extreme zoom. Bound concurrent decodes and evict least-recently-used decoded previews by estimated bytes. Track an approximate RGBA cost of width × height × 4. Record cache limits per test device. Release unused object URLs and image bitmaps. Evict derivatives before originals under storage pressure.

Move ELK, thumbnail creation, index construction, bulk search and large imports/exports to workers where supported. Pass compact changes or transferable buffers. Include job ID, workspace ID and input revision. Cancel obsolete work, discard stale results and provide a chunked fallback on unsupported browsers. Keep visible input responsive while workers run. WASM is deferred until a CPU profile identifies a specific computation and a prototype wins end to end including transfer cost.

## 5. Persistence, offline operation and recovery

- Validate paste against the editor schema. Accept supported, decodable files. Reuse asset IDs between inline and standalone forms. Garbage-collect originals only when no live record, draft, undo entry or snapshot references them.
- Each mutation has a base revision and inverse. Coalesce typing for at most 300 ms and attempt to flush on blur, editor close and page hide. Serialize writes per entity. Compare revisions inside the write transaction. Show “Saved locally” only when all pending writes succeed. On quota failure, preserve the draft in memory and offer Retry and rescue export. Pending writes can be lost on forced termination.
- Notify other tabs with BroadcastChannel. Re-read affected records and check revisions on resume. Preserve the committed version and offer a conflict copy of concurrent edits. Editor undo takes priority while editing. Close the session as one canvas history entry.
- Cache the shell, both routes, fonts and versioned worker bundles after first load. Indicate offline readiness only after completion. Defer service worker activation until writes finish. Test offline hard reloads on both routes.
- Export a consistent ZIP containing `manifest.json` with schemaVersion, date, rootCanvasId and file list, `workspace.json` with graph, Inbox and asset metadata, and `assets/<id>.<ext>` for each original. JSON-only exports omit binaries. Markdown includes an attachment directory. PNG and SVG include local assets and exclude UI. Warn about lossy exports.
- Validate versions, expanded sizes, safe paths, IDs, endpoints, hierarchy and assets. Migrate older formats in staging and reject unknown newer versions. Show counts before Restore. Atomically switch the active workspace pointer and retain the previous workspace for rollback.
- Proposed snapshot policy is one per active day after changes, retaining seven when space permits. Clearing site data can erase all local snapshots. Offer external ZIP reminders.
- Sanitize pasted HTML and exported SVG. Allow HTTP(S) links with tab isolation. Sync requires explicit consent, authentication, owner-scoped access, idempotent queued operations, deletion tombstones and conflict copies. Evaluate Supabase at M7.

## 6. Benchmark protocol

**Status: planned.** Counts describe persisted text notes, connections and distinct image assets. Embed half the images and attach half as separate image nodes. Count standalone nodes separately. Use a deterministic generator with seed 42 and versioned content containing short notes, checklists, long text, captions, cross-group edges and mixed-resolution images. Include 4000 × 3000 originals. Record the actual distribution and storage bytes with the fixture.

| Fixture | Notes | Edges | Images |
|---|---:|---:|---:|
| Small | 100 | 150 | 20 |
| Medium | 500 | 700 | 50 |
| Large | 2,000 | 3,000 | 300 |
| Extreme | 10,000 | 15,000 | 1,000 |

For each size use a spread layout with about 25 notes in view at 100%, then a dense layout placing up to 250 notes and their connections inside the same viewport, allowing overlaps. Record intersecting objects, mounted cards, rendered paths, active editors and resident images separately. Include a fit-all pass showing the entire dataset.

| Measurement | Proposed target on the reference 60 Hz laptop | Start and end |
|---|---|---|
| Pan and zoom | Aim for 60 FPS, 16.67 ms per frame | Foreground continuous gesture, excluding idle time |
| Typing p95 | <50 ms | Input event to the first painted character |
| Create note p95 | <100 ms | Recognized double-click to visible editable caret |
| Local search p95 | <100 ms | Query change to first visible results, warm index, including debounce |

**Runbook**

1. Pin the build, dependency lock, fixture revision, OS, CPU, GPU, RAM, power mode, browser version, refresh rate, device pixel ratio and viewport. Use a production build at 1440 × 900 CSS px, foreground tab and fixed 60 Hz reference device. Check functional flows in Chromium, Firefox and WebKit. Use the same browser and machine for paired measurements.
2. Restore a fresh fixture before each run. Measure cold open, index build and first image decode separately. Warm the scene once, then collect five measured runs per combination. Disable extensions. Capture detailed profiler traces in separate diagnostic runs.
3. Pan for 10 seconds, zoom repeatedly from 150% through all detail bands to 5% and back, fit all, then drag a highly connected node for 10 seconds. Exercise 50 keystrokes, 20 note creations and 20 searches per run. Reset changes between scripts. Check that the active editor survives viewport changes.
4. Repeat interactions while generating thumbnails and running layout or export. Visit ten image-heavy areas and return to the start three times. Record peak and settled memory where available, cache bytes, active object URLs, long tasks, worker time and dropped frames. Investigate sustained growth after eviction. Report unavailable metrics explicitly.
5. Report each run’s p50/p95 latency, median FPS across runs, p95 frame interval and share of intervals over 33.3 ms. Use browser presentation traces where available. Label animation-frame timing as a proxy. Save raw samples, fixture seed, visible counts, errors and baseline deltas. Compare like-for-like runs. Never pool dense and spread results.

### Decision rules

Proposed initial release gate for Small and Medium spread runs: at least 58 FPS median on the reference device, at most 1% of frame intervals over 33.3 ms and all three latency targets met in at least four of five runs. The 60 FPS objective remains the design target. Dense, Large and Extreme runs establish the operating envelope. Publish misses and any untested cases. A crash, lost edit, broken edge, incorrect selection or failed restore blocks release at any tested size.

When a target fails, reproduce on two fresh batches and isolate React reconciliation, DOM layout, SVG paint, image decoding, spatial queries and worker transfers. Fix the measured cause and repeat. If SVG or DOM costs still dominate, prototype B behind a flag, starting with edges and guides, then low-zoom cards. Compare the same build, seed and gestures against A. Promote a stage only if it resolves the relevant miss without degrading input, fidelity, accessibility, persistence or recovery. Keep the A fallback until parity is verified. Renderer changes require no database migration.

## 7. Test layers

Unit-test colors, portal projection, camera round trips, bounds, curve visibility, snap thresholds, migrations and inverses. Integration-test repository rollback, shared assets, concurrent tabs, stale worker results, capture retries and restoration. Run the PRD journey end to end across the browser matrix. Exercise renderer-independent command replay with a test adapter before adding B.
