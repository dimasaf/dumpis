# Architecture decisions

## One replaceable renderer

The geometry and domain modules own world coordinates, colors, record types, reversible changes and transforms. The presenter selects cards with an R-tree and emits a renderer-independent scene. React Flow 13 translates controlled viewport and node changes into intents inside its own adapter. The fake adapter exercises the same interface. A dependency guard runs with lint and in CI.

The adapter keeps measured dimensions between controlled updates. During early checks a temporary hidden node caused Chromium to drop the selection during rapid typing. Retaining bounds and focusing only a visible editor fixed it. Drag previews update on animation frames and only the final positions enter history. A renderer removal event cannot delete a record.

An overscan of 160 CSS pixels surrounds the viewport. Selection, editor and keyboard focus are pinned. A second R-tree holds the control bounds of cubic Bézier curves. Subdivision rejects empty portions of a candidate's bounds without dropping a crossing when both ends are offscreen. A conservative margin allows for handle offsets. The React Flow adapter supplies hidden geometry for those endpoints, not card content or image decodes. The canvas, preview, exports and culling share balanced Bézier geometry. Compact arrowheads shrink for short connections and align with the visible curve near each tip. Routing fixes the approach at each chosen handle; it does not route around cards.

Low zoom uses stable card bounds, summaries, first lines, thumbnails and blocks. Below 10%, group and ungrouped totals replace individual cards and lines except pinned records. A cross-group connection counts once in each participating group. Totals are computed on demand, not persisted. This is not a spatial summary of group-to-group routes.

## Arrangement and orientation

Snapping uses measured world boxes and a six-screen-pixel tolerance. Guides and previews never enter history. Tidy works on a temporary selection graph. Moving cards changes positions in one command, not edge records. A changed selection, drag or obsolete graph invalidates pending work.

Camera history is separate from graph undo. The minimap and temporary overview draw color-batched SVG paths without mounting cards, decoding images or persisting the overview transform. Z release projects the pointer back to the prior scale. Escape, resize or focus loss dismisses the overlay without navigating. Detail transitions retain the richer band for a 3% margin on zoom-out except at the hard 10% aggregate threshold.

## Commands, writes and recovery

Each graph command holds before and after records. Inverting the list in reverse order implements undo. Creating a branch and finishing its first edit form one history entry. Tiptap handles history during editing. An empty new note is cancelled on exit.

Zustand owns the in-memory projection and UI. A serialized write queue coalesces successive typing updates for up to 180 ms and camera and draft updates for up to 150 ms. Closing the editor, blurring or hiding the page requests a flush. A failed write remains queued. Dexie checks revisions in the same transaction as mutations, tracking committed revisions separately from the undo stack. Physical version 2 adds a compound canvas index and initializes absent node revisions. The ZIP schema is versioned separately.

BroadcastChannel signals remote changes. Users can reload a clean view. Concurrent updates to one note offer a new ungrouped copy, preserving the committed version. For mixed conflicts, the rescue file is the fallback. A forced termination can lose pending writes. The first iteration eagerly loads graph records. Asset bytes are requested separately.

## Design interpretation

The written dimensions and colors take priority over sampling the scaled reference images. The empty prompt is centered slightly right of the viewport midpoint to account for the sidebar. The toolbar stays at screen scale. Formatting actions stay available throughout editing to support commands at an empty caret. Headings serve as optional titles. Test fixtures exercise the five screen states through real actions with fewer notes than the example scenes. The production workspace contains no demo graph.

## Local attachments

Standalone and inline images share an immutable asset ID. Width and caption belong to the occurrence. Moving into a new note keeps the card ID. Merging into another note redirects incident lines, drops a resulting self-loop and preserves a main role only within the same group. The inverse restores the originals. A pending import is staged in memory and committed with its first referring record, not ahead of it. A failed write retains the staged file for retry. A storage probe before the first image write detects profiles that reject IndexedDB Blobs, including private WebKit. Only those profiles store buffers and reconstruct typed Blobs on read.

On startup, an exclusive Web Lock permits orphan collection only when no cooperating tab holds history. Each open workspace then holds a shared lock. Collection scans canvas, Inbox and snapshot references in one transaction. It skips legacy assets, unknown snapshot formats and browsers without locks. A draft owns its image separately until submission.

One import worker at a time builds aspect-preserving previews without upscaling. Visible images request a tier by rendered size, zoom and pixel density. The preview pool shares requests, limits concurrent loads to four and evicts least recently released previews above 256 entries or an estimated 64 MiB of RGBA pixels. Visible leases can exceed either limit. Originals are released immediately after the last viewer. Cancellation releases the decode slot without waiting for a browser decode promise to settle.

## Subcanvases and navigation

The workspace graph owns all canvases. The active scene exposes only its own nodes and groups. Moving cards creates a fresh child and one portal in the same reversible transaction. Whole groups move intact. A partial single-group move leaves a portal in that group and transfers a moved main role to it. A mixed selection leaves an ungrouped portal. Portals cannot be duplicated or silently deleted.

An edge belongs to its endpoints’ nearest common ancestor. Only the scene substitutes the immediate child portal for a hidden endpoint. Stored IDs never change during projection. Unpacking respects the portal’s displacement and preserves direct links to the portal as a named text anchor. A stale removal that would strand newly added child records aborts the write. This is not a general cross-tab merge.

Each canvas keeps its own viewport, active group, visibility filter and pre-focus return camera. Entering a canvas records its ID in local settings. Breadcrumbs derive from parent links, not an independent history stack. Undo and redo switch to the owning canvas before applying the command. Root records from earlier builds are normalized on load without replacing the existing IndexedDB stores.

## Local search

The text index is derived, not persisted. The app sends text fields and incremental changes to a workspace-local worker, including inverse commands. Geometry-only edits do not change the index. For queries of at least three characters the rarest three-character substring narrows candidates; the entire query must still occur contiguously. Shorter queries scan indexed strings. The UI limits content results to 80 and ignores superseded responses. If workers are unavailable the same index builds in batches on the main thread.

Search resolves each hit against the workspace graph at navigation time. A connection result frames its visible representatives, not hidden child coordinates. Search does not fetch link metadata or load image bytes.

## Capture and Inbox

The dialog and direct route use one workspace draft. The first open moves any legacy settings text to that workspace. A changed draft receives a fresh capture ID; writes compare the prior ID to detect a newer draft from another tab. A save waits for preceding writes, checks the active workspace, checks for an existing receipt, and revalidates the group and canvas. The new card or Inbox item, image, receipt and draft removal commit together. Only then does the controller project the command and record its inverse. Undo does not erase the receipt. A repeated submission cannot re-create an item already moved out of Inbox.

The insertion search starts 24 world pixels to the right of a group and walks a square spiral against the canvas spatial index. Offscreen bounds use estimates until measured. Inbox items do not have world coordinates. Placing one creates a card and deletes the Inbox record in a single reversible command.

## Offline shell

Only the normal production build emits and registers the service worker. Both navigations use the same cached HTML; versioned JS, fonts, CSS and workers are cached with build-time integrity hashes. Readiness requires control of the page, a matching shell version and the complete cache. Failed installation never marks a page ready. An update waits for the previous clients to close; there is no forced takeover of a running editor. User records and images stay in IndexedDB, not the shell cache.

## ZIP version 1

A single read transaction takes a consistent snapshot of the active workspace, including the capture ledger and draft. Export includes only referenced originals. It excludes derivative images, object URLs, search postings, selection and session history. The first ZIP format uses stored entries with fixed headers because media is already compressed. Recovery rejects compressed or repackaged archives. It bounds the entry count and byte sizes before copying entries and checks the canonical ZIP bytes, including CRCs and both sets of headers. CRCs detect corruption, not malicious authorship.

Validation and image decoding run before any switch, in a dedicated worker when available. The validator checks IDs, graph structure, portal ancestry, edge ownership, link schemes, document structure, file references and image dimensions. Images are decoded sequentially to regenerate previews. There was no prior released ZIP schema; unknown versions are refused. A validated preview is held in memory until confirmation. Closing it discards the job. One Dexie transaction writes a fresh workspace with the same entity IDs and swaps the active pointer. An abort rolls everything back. The previous workspace remains available for rollback; stale tabs cannot write graph changes to an inactive workspace. Restoring repeatedly can consume additional storage.

## Roadmap boundaries

Flow and Tree run the [ELK layered algorithm](https://eclipse.dev/elk/reference/algorithms/org-eclipse-elk-layered.html) in a dedicated worker. Without workers, batched ranking preserves direction and selection bounds but spacing can differ. No second renderer, sync provider or backend is enabled.

## Local history and portability

Daily snapshots use the existing workspace-scoped store. A separate transaction after a committed change checks the local date, reads durable records, pins asset IDs and rotates seven entries atomically. This protects the successful edit if the snapshot exceeds quota. Draft images are still inline before capture, so the snapshot pins a separate draft key. Restore uses the same new-workspace switch as a ZIP. Snapshots are local history, not additional copies in an external backup.

Content exports read a committed workspace after pending writes settle. Later edits cannot change that copy. A dedicated worker produces the download, or the browser falls back to batched local processing. Markdown points to original files and uses stable canvas filenames rather than user titles. Visual exports project portal endpoints, lay out cards independently of the viewport, and share drawing operations between PNG and SVG. This avoids mounting offscreen editors and including interface controls. SVG uses escaped text and embedded raster data, not user markup. JSON and Markdown omit drafts and capture receipts.
