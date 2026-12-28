# Development Roadmap · Local-first web canvas

**Revision 2 · December 23, 2026** | [PRD](01-PRD.md) · [Design system](02-Design-System.md) · [Technical specification](03-Technical-Specification.md)

Start with React Flow. Build a working path from first note to offline recovery, then extend organization and portability. Measure rendering from the first interactive slice. Keep a Canvas 2D + DOM alternative available through the renderer contract. No WASM or second production renderer is scheduled. Milestones describe planned work and depend on test evidence.

## Delivery sequence

| Stage | Depends on | Product increment | Exit evidence |
|---|---|---|---|
| M0 · Foundations | — | SPA shell, routes, five visual fixtures, local schema, renderer contract and deterministic fixture generator | Empty unbranded workspace without login. CI enforces adapter imports. Generated counts match all four fixtures. |
| M1 · Write and persist | M0 | P01–P02 and P08 foundation. React Flow, camera, drag, resize, free text, single editor, undo and autosave | Reload preserves content, formatting, world positions and camera. Failed writes never claim success. Record Small and Medium text-only baselines. |
| M2 · Connect and attach | M1 | P03–P04. Inline and standalone images, captions, previews, links, handles, Bézier labels and directions | Undo a branch and move images in both directions without broken references. Run all sizes with edges and images. Compare culling modes and inspect dense zoom. |
| M3 · Organize and search | M2 | P05–P06. Sidebar, color overrides, focus, portal projection, breadcrumbs and search index | Navigate three groups and two portal levels. Restore focus, camera and colors. Run full search latency tests and decide whether a B prototype is justified. |
| M4 · Capture and recover | M3 | P07–P08. Inbox, #group routing, `/capture`, offline caching, ZIP backup and staged restore | Pass R1–R9 below. Publish measured limits and renderer decision. **Local MVP.** |
| M5 · Arrange and navigate | M4 | P09–P10. Smart snapping, Tidy, minimap, camera history, temporary overview and refined semantic zoom | All three layouts preserve outside positions and support one-step undo. Repeat drag and overview during worker jobs across all sizes. |
| M6 · Portability | M4, with final regression after M5 | P11. Snapshots, Markdown, JSON, PNG and SVG | Restore an older snapshot, open exports in another app, verify attachments and repeat the full matrix. **Complete local release.** |
| M7 · Optional sync | M6 and provider decision | P12. Explicit opt-in, authentication, asset transfer, conflicts and disconnect | Two offline devices reconcile with both conflicting versions recoverable. Opt-out retains local functionality and data. |

## First implementation backlog

- [ ] **T01** Configure strict TypeScript, Vite, lint, tests and static deployment. Verify direct navigation to `/capture`.
- [ ] **T02** Add design tokens, local Geist, Phosphor and floating controls. Keep sample content in fixtures only.
- [ ] **T03** Define graph records, camera math, the intent interface and a fake renderer. Test world-to-screen round trips at 50%, 100% and 200% after panning.
- [ ] **T04** Implement the Dexie repository with root creation, migrations, revision checks, rollback and simulated quota failure.
- [ ] **T05** Generate seeded datasets. Add production-build gesture replay, sample export and fixture reset. Record environment details before benchmarking.
- [ ] **T06** Implement controlled React Flow inside its adapter. Keep node identity stable, isolate store subscriptions and batch pointer previews. Verify that culling cannot delete data.
- [ ] **T07** Integrate one Tiptap editor, static previews, clipboard validation and autosave. Test IME, keyboard priority and focus during pan.
- [ ] **T08** Record create, type, drag, undo and reload. Save baseline screenshots, timings, mounted counts and traces. Label early text-only results as partial.

## Performance work and stress tests

Use the [benchmark protocol](03-Technical-Specification.md#6-benchmark-protocol) as the source of truth for timing, layouts, repetitions and thresholds. Use seed 42. Treat the last row as a capacity experiment until verified.

| Scenario | Stored notes | Edges | Images | Primary question |
|---|---:|---:|---:|---|
| Small | 100 | 150 | 20 | Does optimization overhead slow everyday input? |
| Medium | 500 | 700 | 50 | Can the reference laptop sustain the normal editing targets? |
| Large | 2,000 | 3,000 | 300 | Do rendered counts and decoded memory stay bounded during navigation? |
| Extreme | 10,000 | 15,000 | 1,000 | What fails first at fit-all, in dense areas and during recovery? |

**M1–M2.** Establish frame and input baselines. Compare built-in culling on and off. Try shared R-tree queries when useful. Add static previews, compact low-zoom blocks and group summaries early enough to test fit-all. Use bounded derivative caches, lazy loading and worker image processing. Test crossing edges with both endpoints outside the viewport.

**M3–M4.** Add search indexing, portal projections and real capture traffic. Run five measured repetitions per size and layout after warm-up. Test spread, dense, fit-all, typing, creation, search, pan, zoom, high-degree dragging and memory recovery. Record cold open separately. Use the actual loaded and visible counts alongside total records.

**M5–M6.** Repeat with snapping, minimap, semantic zoom transitions and concurrent layout or export. Profile R-tree update cost and worker transfers. Recheck keyboard focus, stale layout rejection and editor stability at zoom thresholds.

### Renderer decision after each full run

1. **Keep A** when targets hold. Store the selected configuration, baseline and known operating limits.
2. **Optimize A** when a miss reproduces. Attribute time to component updates, SVG paint, DOM layout, image decoding, queries or worker transfers. Change one variable per comparison.
3. **Prototype B conditionally** if rendering still dominates after tuning. Replace edges and guides first, then simplified cards at low zoom. Keep DOM editing and accessible controls. Use a feature flag and share the command log, graph and database.
4. **Adopt or roll back** using identical fixtures and gestures. Require a resolved performance miss and passing visual, keyboard, hit-test, undo, persistence and restore tests. Keep A available for rollback. Consider WASM only for a separately measured CPU hotspot.

## Local MVP release checklist

| Test | Required evidence |
|---|---|
| R1 · End to end | Run all six PRD steps from a clean profile. Find “warmer” after restart. |
| R2 · Visuals | Compare five unbranded states at ultrawide and 1440 × 900. Keep editor and Save accessible at 1024 × 768. |
| R3 · Input | Test keyboard-only navigation, IME, layered Esc, dialog focus, reduced motion and menu alternatives to reserved shortcuts. |
| R4 · Offline | After cache readiness, disconnect and hard-reload both routes. Add text and photos. Verify no content leaves the device. |
| R5 · Conflicts | Edit one note in two tabs, retry after quota failure and replay one capture ID twice. Preserve both edits and create only one capture. |
| R6 · Recovery | Compare IDs, coordinates, content, counts and original asset bytes across ZIP restore. Reject corrupt archives without changing active data. |
| R7 · Usability | Run five new-user sessions. At least four should create a note in ten seconds and find a previous idea without help. |
| R8 · Performance | Aim for 60 FPS at 60 Hz and 16.67 ms per frame. Target p95 typing below 50 ms, creation and warm search below 100 ms each. Apply the proposed Small and Medium spread gate in the specification. Report dense and larger results separately. |
| R9 · Integrity under stress | Verify that culling, cancelled jobs, temporary views and adapter changes preserve edits, endpoints, selection and backup integrity. Track editor count and retained image memory. |

Block release on data loss, corrupted restoration, silent overwrite, failure of offline startup after cache readiness, crashes or broken graph interactions. Investigate failed acceptance gates before sign-off. Publish skipped cases and their reasons. Record browser, hardware, build, steps, traces and corrective action for each failure.

### Benchmark report template

| Build / device / browser | Fixture / layout / seed | Adapter and culling | Visible / mounted | FPS / p95 frame ms / slow % | p95 type / create / search ms | Peak / settled memory | Verdict / trace |
|---|---|---|---|---|---|---|---|
| Pending | — | — | — | — | — | — | Awaiting implementation |

Before M7, decide provider costs, retention, server deletion and conflict resolution. All M0–M6 functionality must remain available without an account.
