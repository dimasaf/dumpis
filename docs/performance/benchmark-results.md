# Performance measurements

New runs record the hash of `bun.lock`. Historical measurements retain their original lockfile hashes and commands.

The measurements below predate the moving dots’ color correction, the solid charcoal canvas, and the current glass finish with thinner card borders.

The UI update after M6 changes text sizing, card borders, toolbar icons and group label placement. The dumpis rename updates the browser tab title, project metadata and the label for ungrouped notes. The recorded builds predate both updates; the performance matrix was not rerun for them.

Serendipity ranks placed cards and scans connections when opened. Shuffling reuses those rankings. For an image source, color comparison samples cached previews in one canvas readback without loading additional images. The measurements below predate Serendipity; opening and shuffling have not been benchmarked.

## M6 · Portability

[Raw samples and fit screenshots](m6/) · HTML hash `75976d1d2e`, lock prefix `9e32884fad18`, Apple M1, 8 GiB, Darwin 27.2.0 arm64, Node 24.22.3, headless Chromium 161.0.8219.4 at 1440 × 900, reduced motion. `RESULTS="$(mktemp -d)" npm run benchmark:m6`, then `npm run build`. Short Small spread smoke first. No prior evidence replaced.

All 40 measured runs completed without harness errors. Each combination had one discarded warm-up and five fresh-profile runs. Replay v6 uses the M4 seed 42 media workloads, with automatic snapshots, snapping, the minimap enabled after search, and a Markdown export initiated before pan. All 40 archives had a nonempty README and the expected count of nonempty original attachments. All 40 worker intervals overlapped pan. This does not mean the worker occupied the full ten seconds. The archive checks run after pan. Source capture, worker startup, posting, archive generation and download are different costs: the worker column measures only post to reply, including startup and message transfer. Synchronous posting peaked at 38.8 ms.

Cells are medians of five run-level summaries, not pooled percentiles. Frames are **FPS / p95 ms / % over 33.3 ms**. Latencies are p95 milliseconds in **type / create / search / capture** order. Worker and overlap times are milliseconds. Heap is sampled peak / settled JS MiB during navigation, not process RSS. Pass counts use the conservative M4 screen, excluding capture. Frame callbacks are not physical presentation measurements.

| Dataset | Pan | Zoom | Drag | Input p95 | Worker / overlap | Heap | Pass |
| --- | --- | --- | --- | --- | --- | --- | ---: |
| Small spread | 60/16.8/0 | 60/16.7/0 | 60/16.7/0 | 32.9/41/32.4/96.5 | 25/18 | 34.1/15.0 | 5/5 |
| Medium spread | 60/16.7/0 | 59.1/16.8/0.8 | 60/16.8/0 | 32.9/42.3/33.8/109.5 | 40.1/30.9 | 43.4/15.8 | 5/5 |
| Large spread | 60/16.7/0 | 46.2/33.4/8.5 | 60/16.7/0 | 33/41/50.5/302.2 | 142/126.2 | 88.2/18.8 | 0/5 |
| Extreme spread | 60/16.7/0 | 26.1/100/11.1 | 59.9/16.8/0.2 | 50/86.9/50.6/1298.6 | 488.9/446.9 | 289.6/33.4 | 0/5 |
| Small dense | 60/16.7/0 | 60/16.7/0 | 60/16.7/0 | 32.7/38.2/45.3/64.2 | 26/15.7 | 24.6/16.3 | 5/5 |
| Medium dense | 24.7/66.7/59.7 | 47.4/50/12.1 | 60/16.8/0 | 33.5/73.2/57.9/207.3 | 70.1/30.9 | 54.4/22.2 | 0/5 |
| Large dense | 21.7/83.3/69.2 | 19.6/250/35.8 | 56.9/33.3/3.3 | 50.1/125/65.2/379.8 | 235.2/165.5 | 132.1/27.5 | 0/5 |
| Extreme dense | 19.6/83.4/66.5 | 12.6/333.3/37 | 52/33.4/9.2 | 82.1/239.7/75.5/1345.3 | 777.5/681.6 | 404.5/42.8 | 0/5 |

**Release remains open.** Medium spread was close to the isolated M4 repeat, while Extreme spread zoom was again about 26 FPS. Dense Medium and larger remain below budget. Keep DOM/SVG pending controlled profiling. First capture now includes the daily snapshot in a fresh profile: Extreme dense measured 1,324–1,370 ms on the first submission versus 125–220 ms on the next two. The three-sample p95 is the maximum. Profile snapshot creation separately before attributing the full difference to it. These runs do not measure every export format at scale, extended leak behavior, real-device presentation or first-use success.

## M5 · Arrange and navigate

[Gesture samples and spatial timings](m5/) · `RESULTS="$(mktemp -d)" npm run benchmark:m5`, then `npm run build`. Apple M1, 8 GiB, Node 24, Chromium headless, 1440 × 900, reduced motion, build `c6d6de35f0`. Seed 42 media fixtures, minimap visible, snapping enabled. **One diagnostic per gesture per dataset, not a five-run release gate.** Each layout request uses two selected cards, not the full dataset. The drag starts on their marquee and travels 120 × 80 CSS pixels in 12 steps. The separate Z hold runs after reload. Worker timestamps include initialization, scheduling and transfer.

Every gesture overlapped a real Flow request. All eight drags terminated the job on movement; only the two intended positions changed, and undo restored them in IndexedDB. All eight overview jobs returned positions. Drag FPS covers the short gesture, not sustained concurrency. Entry and release are automation plus two animation callbacks, not display measurements.

| Dataset | Mounted cards at drag | Drag FPS / p95 ms | Drag overlap ms | Z enter / release ms | Overview job ms | Spatial p95 µs |
| --- | ---: | --- | ---: | --- | ---: | ---: |
| Small spread | 27 | 60.0 / 16.8 | 15.1 | 24.2 / 33.9 | 144.1 | 0.95 |
| Medium spread | 26 | 60.5 / 17.1 | 16.2 | 23.6 / 48.5 | 197.0 | 9.95 |
| Large spread | 27 | 59.5 / 19.3 | 16.4 | 22.6 / 115.4 | 335.0 | 6.68 |
| Extreme spread | 26 | 56.8 / 29.8 | 16.4 | 52.2 / 252.1 | 562.5 | 13.92 |
| Small dense | 107 | 60.3 / 17.3 | 16.6 | 23.8 / 32.7 | 136.8 | 1.23 |
| Medium dense | 261 | 57.6 / 18.9 | 15.3 | 43.4 / 85.7 | 284.3 | 1.20 |
| Large dense | 267 | 53.2 / 20.9 | 19.0 | 61.9 / 244.5 | 314.9 | 5.14 |
| Extreme dense | 261 | 52.2 / 22.0 | 15.0 | 70.9 / 73.1 | 183.7 | 14.20 |

Synchronous `postMessage` took 0–0.1 ms at timer resolution. This excludes worker startup, reply and queueing. The separate Node spatial probe used note positions, width 240 and default height, without media cards. After one warm batch, 100 batches of 100 `Spatial.update` calls alternated the first two cards ±120 units. The last column is nearest-rank p95 of per-batch means, not individual event latency. These costs do not explain the slowest overview returns. Profile mounting and image work at the destination before drawing renderer conclusions. Large selections, sustained mixed work and physical presentation remain unmeasured.

## M4 · Capture and Recover

**Keep and optimize the current DOM/SVG renderer.** Small spread passed all five initial trials. Medium spread missed the proposed gate. Two fresh standalone retries met it. Do not discard the initial misses: the first matrix shared a laptop with other browser checks, and the physical reference-device protocol has not been completed.

[Raw matrix and fit screenshots](m4/) · HTML hash prefix `5a001bf446`, lock `b44f471922`, replay v5, M2 media fixture v2 seed 42, tree culling, Apple M1 (8 cores, 8 GiB, Metal 4), macOS 27.2.1 arm64, Node 24.22.3, Chromium 161.0.8219.4 headless, 1440 × 900 CSS pixels, DPR 1, reduced motion. AC connected and low power off when sampled, not controlled throughout. Viewport frame callbacks are proxies, not physical display traces.

Each size and layout had one discarded warm-up and five measured runs in fresh profiles. All 40 runs completed with no harness errors. Each measured run verified three persisted Inbox submissions, 20 searches, 10-second pan and high-degree drag, a wheel zoom sweep, 20 creations, 50 keys, fit-all and 34 image stops (start, then three circuits of ten destinations and a return). Synthetic JPEGs and their previews were seeded before measurement. Initial counts include occluded cards, but exclude invisible curve endpoints. Fit-all uses group summaries when the scale drops below 10%. Counts, camera transforms, actions, cold timings and raw samples are in each JSON.

All cells below are medians of five run-level statistics. Frame cells show **FPS / p95 interval ms / percentage above 33.3 ms**. Input cells show **p50 / p95 ms** using nearest rank. Each run passes the conservative screen only if pan, zoom and drag each reach at least 58 FPS with at most 1% slow frames, and typing, creation and search p95 are below 50, 100 and 100 ms respectively. Capture is diagnostic only; its p95 is the slowest of three Enter-to-dismissal samples including automation and two frame callbacks.

| Spread | Pan | Zoom | Drag | Type | Create | Search | Capture | Pass |
| --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| Small | 60.0/16.7/0.0 | 60.0/16.7/0.0 | 60.0/16.7/0.0 | 32.0/32.8 | 39.3/40.3 | 30.6/43.2 | 53.4/95.1 | 5/5 |
| Medium | 60.0/16.8/0.0 | 51.5/33.3/5.9 | 60.0/16.7/0.0 | 31.7/32.9 | 60.1/70.7 | 69.4/115.5 | 95.5/113.7 | 1/5 |
| Large | 60.0/16.7/0.0 | 43.4/50.0/9.5 | 60.0/16.7/0.0 | 32.4/32.8 | 36.0/42.3 | 38.1/58.1 | 93.6/113.6 | 0/5 |
| Extreme | 60.0/16.7/0.0 | 25.9/83.4/11.1 | 60.0/16.8/0.0 | 48.7/49.7 | 59.2/74.0 | 41.2/69.7 | 108.6/113.3 | 0/5 |

| Dense | Pan | Zoom | Drag | Type | Create | Search | Capture | Pass |
| --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| Small | 60.0/16.7/0.0 | 60.0/16.7/0.0 | 60.0/16.8/0.0 | 32.1/32.9 | 36.8/50.3 | 29.8/46.3 | 62.3/75.7 | 5/5 |
| Medium | 20.2/99.9/63.2 | 35.0/83.4/19.5 | 55.8/33.3/3.9 | 32.5/41.6 | 68.1/73.6 | 60.0/83.3 | 161.3/180.3 | 0/5 |
| Large | 20.0/83.4/67.0 | 19.2/250.0/32.7 | 53.2/33.3/5.7 | 49.0/49.5 | 90.5/117.3 | 53.3/71.8 | 170.9/179.1 | 0/5 |
| Extreme | 21.6/83.3/62.1 | 12.2/333.4/36.6 | 59.1/16.8/0.7 | 49.3/66.0 | 94.8/109.1 | 41.4/71.4 | 177.6/182.8 | 0/5 |

### Cold open and repeated navigation

Cold columns are milliseconds to first card DOM after a seeded reload with HTTP cache and service worker bypassed, first index submission to a worker reply, and duration of the first blob decode. They overlap. Memory is peak sampled / settled MiB during the recovery loop, not continuous process or GPU usage. Settled heap follows forced GC at the same starting view. Previews estimate RGBA cost; active leases can exceed the idle budget.

| Layout | Visible / mounted / paths / visible images | First card / index / decode | Long tasks | JS heap | Previews | Live URLs |
| --- | --- | --- | ---: | --- | --- | --- |
| Small spread | 27/33/85/12 | 57.5/37.1/2.6 | 0 | 23.8/14.7 | 10.2/10.0 | 19/18 |
| Medium spread | 26/31/97/14 | 164.4/88.7/8.0 | 5 | 45.6/15.4 | 10.6/10.6 | 16/16 |
| Large spread | 27/32/111/15 | 349.2/110.3/11.4 | 60 | 73.7/18.3 | 14.0/13.8 | 26/25 |
| Extreme spread | 26/31/98/14 | 1389.4/255.9/2.8 | 93 | 205.6/32.5 | 12.2/12.2 | 20/20 |
| Small dense | 107/108/150/17 | 65.9/55.0/15.5 | 0 | 29.5/15.9 | 11.3/10.2 | 26/23 |
| Medium dense | 261/314/585/36 | 151.5/245.4/60.4 | 160 | 55.2/21.7 | 30.2/25.4 | 66/58 |
| Large dense | 267/321/865/140 | 381.1/398.1/81.8 | 252 | 115.1/27.1 | 63.9/63.8 | 91/85 |
| Extreme dense | 261/314/852/134 | 1197.3/555.1/87.9 | 305 | 411.5/41.9 | 63.9/57.9 | 88/78 |

Extreme dense retained heap at the start and returns: 39.8, 41.5, 41.8, 41.9 MiB. Growth slowed over three passes. This does not prove the absence of leaks. Compared with the single short M2 runs, Large spread zoom remained near 44 FPS and Extreme spread near 26 FPS. Dense zoom still falls well below budget. The additional traffic and changed sampling prohibit a precise regression claim.

### Diagnostics

**[Isolated Medium spread repeat](m4/isolated/): 5/5 passed.** HTML hash prefix `8e7f7a8fe5` includes the final keyboard fix for opening commands from search. The independent five-run batch had median pan / zoom / drag FPS of 60.0 / 59.5 / 60.0. Zoom p95 was 16.7 ms with a median 0.85% slow frames. Median run p95 was 32.7 ms typing, 41.8 ms creation, 42.1 ms search and 94.3 ms capture. No harness errors. This is consistent with sensitivity to competing workload, not proof of a specific cause. Small was not rerun on this exact build.

- The three Medium spread search misses had DOM p95 of 2.7, 3.9 and 3.1 ms. The delay came after result commit. [Retry 1](m4/retry-1/) and [retry 2](m4/retry-2/) used independent warm-ups on the same build. Zoom reached 59.0 and 59.5 FPS with 0.85% and 0% slow frames. Warm search p95 fell to 42.9 and 43.3 ms.
- Separate Medium zoom traces ([spread](m4/medium-spread-zoom.json.gz), [dense](m4/medium-dense-zoom.json.gz)) show inclusive renderer-thread FunctionCall duration rising from 400 to 927 ms, layout from 68 to 155 ms, paint from 55 to 204 ms and layerization from 46 to 228 ms. Events can nest; do not add them. The traces do not isolate SVG from DOM or React. Reduce work at zoom transitions and remeasure before prototyping a replacement.
- A separate production-mode Medium recovery check cancelled import while preserving selection, then round-tripped 525 cards, 700 edges, 50 originals and a draft image. All 51 originals matched byte for byte. This was not concurrent gesture profiling.
- Remaining gaps: actual presentation, controlled hardware, concurrent thumbnail/export stress, extended memory soak and first-use sessions. The gate is not release sign-off.

```sh
M4=1 RESULTS="$(mktemp -d)" npm run benchmark
M4=1 SIZES=Medium LAYOUTS=spread RESULTS="$(mktemp -d)" npm run benchmark
npm run build
```

## M3 · Organize and Search · 2026-12-23

**39 of 40 measured runs met the warm search target of p95 below 100 ms.** The only miss was Extreme dense run 5. Keep the DOM/SVG renderer. The miss did not repeat in either fresh batch, and these timings do not attribute the delay to the renderer. This is not a release pass.

[Raw search results](m3/) · benchmark HTML SHA-256 prefix `24b5877fce66`, lock prefix `d66c2b07f9cb` · Apple M1, 8 cores, 8 GiB, macOS 27.2.1 arm64, Node 24.22.3, headless Chromium 161.0.8219.4, 1440 × 900, reduced motion. This was a shared local machine, not a controlled reference laptop. Some of the earlier cases ran alongside functional checks.

Each size and layout uses the M2 seed 42 media plan below, including groups, labeled curves and captions. The driver starts a fresh, isolated workspace for the discarded warm-up and each of five measured runs. It primes the index in each, then submits 20 distinct queries, including late notes, multiword text, mixed case, standalone and inline captions, group names, connection labels and misses. All 800 measured samples returned the expected visible result or empty state. No recorded page, console or query errors.

Timing starts at the input event, includes the worker round trip and result rendering, and ends after two animation frames. It is a paint proxy, not a physical presentation trace. The DOM column stops as soon as the current query's results are committed. Percentiles use nearest rank within each run. Numbers are milliseconds, rounded to one decimal. Neither layouts nor runs were pooled.

| Spread | Median of run p50s | Run p95s in order | Highest DOM p95 | Runs below 100 ms |
| --- | ---: | --- | ---: | ---: |
| Small | 30.6 | 37.8, 45.9, 39.3, 40.4, 49.0 | 0.9 | 5/5 |
| Medium | 30.8 | 34.0, 39.2, 34.4, 44.9, 42.7 | 1.3 | 5/5 |
| Large | 31.7 | 57.5, 56.1, 63.4, 45.6, 39.7 | 2.2 | 5/5 |
| Extreme | 30.2 | 45.4, 33.4, 45.6, 32.8, 33.7 | 1.2 | 5/5 |

| Dense | Median of run p50s | Run p95s in order | Highest DOM p95 | Runs below 100 ms |
| --- | ---: | --- | ---: | ---: |
| Small | 29.8 | 40.9, 39.9, 38.6, 33.6, 43.6 | 1.2 | 5/5 |
| Medium | 33.4 | 48.2, 47.4, 45.4, 51.9, 57.6 | 1.7 | 5/5 |
| Large | 37.0 | 54.5, 52.4, 50.2, 54.3, 51.9 | 3.5 | 5/5 |
| Extreme | 43.1 | 61.2, 53.2, 57.9, 82.5, 138.5 | 5.8 | 4/5 |

Extreme dense run 5 had 314 mounted cards, 852 rendered paths and 134 images. Four queries exceeded 100 ms. Their DOM results arrived in 1.7–5.5 ms, with no observed long tasks during the query sequence. The delay was after DOM commit. [Recheck 1](m3/recheck-1/) and [recheck 2](m3/recheck-2/) used separate fresh batches with another 20 queries each and p95 of 75.1 and 69.3 ms. Profile actual presentation and scene costs before considering a second renderer. M2 dense navigation misses still stand.

A separate [Small spread text smoke](m3/text/) recorded 60.0 FPS pan, zoom and drag, typing p95 32.7 ms and creation p95 41.1 ms. The search suite does not retest the full gesture protocol, measure cold index construction or cover physical devices, fallback search, nested search timing or other browser engines. Functional tests cover nested result navigation and the fallback index.

Reproduce with Node 24 and `npm ci`:

```sh
RESULTS="$(mktemp -d)" npm run benchmark:search
SIZES=Extreme LAYOUTS=dense RUNS=1 RESULTS="$(mktemp -d)" npm run benchmark:search
npm run build
```

## M2 · Connect and Attach · 2026-12-23

**Keep the DOM/SVG renderer and shared spatial queries. Not a release pass.** Small and Medium spread sustained 60 FPS pan and 60.0 / 59.0 FPS zoom in one short run each. Their typing and creation proxies met the 50 / 100 ms p95 targets. Large and Extreme missed the zoom target even in spread. Extreme also missed both input targets. Dense navigation degraded substantially. Attribute these costs with separate traces before proposing a different renderer.

### Local media run

[Final JSON and fit screenshots](m2/final/) · benchmark HTML SHA-256 prefix `2414a8a264` · Apple M1, 8 cores, 8 GiB unified memory, macOS 27.2.1 arm64 (Darwin 27.2.0), Node 24.22.3, headless Chromium 161.0.8219.4, 1440 × 900 CSS px, reduced motion. Power state and physical display refresh were not controlled. These results are not comparable to the Linux text-only numbers below.

One discarded warm-up and **one measured run** per combination, fresh isolated IndexedDB each time. Gesture cells give **FPS / p95 interval in ms / % over 33.3 ms**. FPS is frame count divided by elapsed sampled time, not a median over repeated runs. Input cells are **p50 / p95 ms**. Counts are initial **intersecting cards / mounted cards / rendered SVG paths**; cards include standalone images and occluded records. Long tasks are counts after startup. Memory is the maximum sampled **JS heap / estimated preview RGBA MiB**, not process memory or continuous peaks.

| Spread | Pan | Zoom | Drag | Type | Create | Counts | Long tasks | MiB |
| --- | --- | --- | --- | --- | --- | --- | ---: | --- |
| Small | 60.0 / 16.7 / 0.0 | 60.0 / 16.7 / 0.0 | 60.0 / 16.7 / 0.0 | 32.2 / 32.7 | 38.6 / 40.4 | 27 / 33 / 85 | 0 | 18.4 / 9.4 |
| Medium | 60.0 / 16.8 / 0.0 | 59.0 / 16.8 / 0.8 | 60.0 / 16.7 / 0.0 | 32.2 / 33.3 | 47.7 / 70.7 | 26 / 31 / 97 | 0 | 19.6 / 10.6 |
| Large | 60.0 / 16.7 / 0.0 | 44.4 / 50.0 / 9.4 | 60.0 / 16.7 / 0.0 | 32.4 / 33.0 | 34.6 / 43.9 | 27 / 32 / 111 | 7 | 23.4 / 11.0 |
| Extreme | 60.0 / 16.7 / 0.0 | 26.1 / 99.9 / 13.8 | 60.0 / 16.8 / 0.0 | 48.8 / 65.1 | 98.0 / 121.6 | 26 / 31 / 98 | 22 | 68.9 / 10.7 |

| Dense | Pan | Zoom | Drag | Type | Create | Counts | Long tasks | MiB |
| --- | --- | --- | --- | --- | --- | --- | ---: | --- |
| Small | 52.7 / 33.4 / 8.6 | 60.0 / 16.7 / 0.0 | 60.0 / 16.8 / 0.0 | 32.1 / 33.0 | 37.1 / 47.1 | 107 / 108 / 150 | 0 | 19.6 / 12.3 |
| Medium | 28.7 / 66.7 / 47.1 | 46.6 / 50.0 / 14.8 | 58.3 / 16.8 / 2.9 | 32.4 / 33.2 | 61.3 / 64.2 | 261 / 314 / 585 | 13 | 37.8 / 26.1 |
| Large | 28.4 / 100.0 / 41.7 | 19.8 / 216.6 / 37.7 | 54.3 / 33.3 / 7.5 | 49.0 / 49.9 | 90.1 / 123.1 | 267 / 321 / 865 | 86 | 68.9 / 100.5 |
| Extreme | 15.2 / 116.6 / 69.6 | 10.4 / 400.0 / 43.9 | 45.2 / 33.4 / 11.5 | 65.7 / 67.0 | 152.5 / 160.0 | 261 / 314 / 852 | 112 | 92.9 / 97.7 |

### What was exercised

- Fixture plan v2, seed 42, replay v4. Small through Extreme: 100 / 500 / 2,000 / 10,000 notes, 150 / 700 / 3,000 / 15,000 edges and 20 / 50 / 300 / 1,000 distinct local JPEGs, half inline and half standalone. Five groups, varied text, tasks, cross-group curves, labels and directions. The largest spread plans fold vertically into strips for the 2% zoom floor. IndexedDB counts and references are checked before timing.
- Images are synthetic patterns, not natural photos. Originals cycle through 4000 × 3000, 1024 × 768, 512 × 384 and 256 × 192. WebP derivatives skip upscaling. Original plus derivative bytes: 740,521 / 1,965,269 / 11,933,501 / 41,095,113, excluding database overhead. Encoding happens before timing, not through the user import worker.
- Real pointer pan and high-degree drag for approximately one second each; 56 wheel events through the zoom bands, reaching 4.74%; 50 keystrokes and 20 new notes; fit-all. Transform samples confirmed motion and the high-degree card returned to its start. Raw times are animation-frame proxies including two settling frames, not presented frames. Input uses beforeinput or double-click to a second animation frame after dispatch or focus. Percentiles use nearest rank. All eight final files had finite positive samples, one editor while typing, no recorded page or typing errors and no pending preview jobs at fit. Path rectangle intersection is a proxy, not exact visible curve length.
- The [initial batch](m2/) exposed overlapping group labels and three unfinished decodes after Large dense zoom. The [intermediate recheck](m2/recheck/) completed Small and Medium but timed out after 30 seconds awaiting idle on Large dense warm-up. It is not a complete sample set. Explicit cancellation now frees slots even if a decode never settles. The final batch retained the idle check. Dense fit screenshots show separated group names and compact references. Large dense still mounts 2,150 cards just above the 10% overview threshold. Extreme dense shows five group totals, no card bodies and no live image leases at fit.
- Four concurrent loads, idle eviction at 256 entries or 64 MiB. Pinned images can exceed the limit: 100.5 MiB sampled in Large dense, falling to 35.25 MiB at fit. This is not a hard memory cap. Inspect cache and SVG costs at band transitions and repeated visits before tuning.

### Matched culling comparison

Earlier benchmark build `63d1e104c0` only, one short sample per cell. **Pan / zoom FPS / creation p95 ms**. Do not mix these with the final thumbnail and cancellation build above. React Flow culling is suspended while editing to keep the editor mounted. Tree mode avoided its high Medium creation cost. The exact gain is uncertain: even tree results varied substantially between batches.

| Scenario | Shared tree | React Flow | Off |
| --- | --- | --- | --- |
| Small spread | 60.0 / 60.0 / 40.2 | 60.0 / 60.0 / 68.3 | 60.0 / 60.0 / 39.7 |
| Medium spread | 60.0 / 59.5 / 39.7 | 60.0 / 59.5 / 148.5 | 60.0 / 57.2 / 72.3 |
| Small dense | 60.0 / 60.0 / 50.5 | 60.0 / 60.0 / 51.8 | 60.0 / 60.0 / 38.6 |
| Medium dense | 54.4 / 57.1 / 72.0 | 28.4 / 53.1 / 151.1 | 25.4 / 47.3 / 72.9 |

Reproduce on Node 24 after `npm ci`. Each output directory below is new. For matched comparisons use `SIZES=Small,Medium` and each of `CULL=tree`, `CULL=flow`, `CULL=off` on the same build. Omit `MEDIA=1` for text-only.

```sh
MEDIA=1 RUNS=1 DURATION=1000 SIZES=Large,Extreme,Small,Medium LAYOUTS=dense,spread RESULTS="$(mktemp -d)" npm run benchmark
npm run build
```

**Not measured:** five ten-second runs on the reference device, browser presentation traces, Firefox/WebKit, cold index and individual first-decode times, search latency, concurrent worker loads, real-photo storage pressure and repeated memory recovery. No release gate or alternate renderer decision follows from these samples.

## M1 text-only baselines (historical)

These are exploratory production-mode measurements on a shared Linux machine. They do not establish the reference-device performance gate. The 500-note dense run missed the zoom target. Keep the current renderer and profile zoom-band transitions with realistic media before evaluating another renderer.

## Environment and method

- Chromium 156.0.8078.79 headless, Linux 6.18.64, AMD EPYC 9V45, five reported logical CPUs, four CPU quota, 16 GiB container limit, Node 24.22.3. The browser context used 1440 × 900 CSS pixels, default DPR 1 and reduced motion. Physical display refresh, GPU and power profile were unavailable. Other checks occasionally shared the machine.
- The JSON files include a SHA-256 of the benchmark HTML entry point, which references content-hashed assets. The lockfile pins dependencies. Build prefixes below identify the exact samples. The final normal production entry point is a separate build.
- Seed 42, React Flow DOM cards, R-tree culling and 160 px overscan. Each run restores text, short checklists and longer notes to a fresh IndexedDB instance. No edges, decoded images or worker traffic in this slice. The initial visible count includes cards behind controls.
- Warm once, replay 10 s panning, a wheel sweep through detail bands, 10 s ordinary card dragging, 50 character inputs and 20 double-click creations. Verify the editor text. The corrected replay does fit-all last. Frame intervals come from requestAnimationFrame. Input timings use beforeinput or dblclick through two animation callbacks, with a focus check for creation. These are paint proxies and include automation overhead. Reload time measures a seeded reload to a visible card. Heap values are coarse performance.memory samples, not process RSS or retained-memory proof.

## Corrected runs

Each row is **one measured run** after warm-up. Do not combine the layouts or treat these values as five-run medians. Timing units are milliseconds. Each frame column lists pan, zoom and drag in that order.

| Size and layout | Visible / mounted initially | FPS | p95 frame | Over 33.3 ms (%) | p95 type / create | Reload | Long tasks | Sampled peak / final heap MiB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [100 spread](v2-Small-spread-tree.json) | 25 / 30 | 60.0 / 60.0 / 60.0 | 16.8 / 16.7 / 16.8 | 0 / 0 / 0 | 33.0 / 62.7 | 96 | 0 | 20 / 15 |
| [500 spread](v2-Medium-spread-tree.json) | 25 / 30 | 59.9 / 60.0 / 60.0 | 16.7 / 16.7 / 16.7 | 0 / 0 / 0 | 46.4 / 79.2 | 96 | 2 | 23 / 23 |
| [100 dense](v3-Small-dense-tree.json) | 100 / 100 | 60.0 / 58.7 / 60.0 | 16.7 / 16.8 / 16.7 | 0 / 0.75 / 0 | 32.9 / 52.1 | 121 | 0 | 25 / 16 |
| [500 dense](v3-Medium-dense-tree.json) | 250 / 300 | 59.1 / 56.5 / 59.5 | 16.8 / 16.8 / 16.7 | 0.84 / 3.57 / 0.33 | 33.1 / 96.6 | 248 | 5 | 108 / 24 |

Spread build 025080f6 mounted 31 cards during typing, with 26 intersecting the viewport. Dense build 6fa592d6 mounted 89 and 265 during typing, with 77 and 191 visible respectively. One editor was active. Fit-all mounted every stored note. No page errors or typing mismatches were recorded in these runs.

## Prior measurements and corrections

- [Small](Small-spread-tree.json) and [Medium](Medium-spread-tree.json) spread on 20c77a38 had five measured runs each. Median pan and zoom FPS were about 59.9 / 60.0 and 59.8 / 59.5 respectively. Medium zoom exceeded 1% slow frames once. Resetting zoom after fit-all landed in empty space for Medium. It missed the drag and measured typing with just one mounted card. Those latency values are unsuitable for comparison. The next sequence moved fit-all to the end and required a drag target.
- The [initial dense](v2-Medium-dense-tree.json) and [two repeat runs](recheck/v2-Medium-dense-tree.json) had more than 250 intersecting cards. The nominal pan start could overlap a card. These and the [100-note pilot](v2-Small-dense-tree.json) are retained for diagnosis. The current script starts in a checked gutter, spaces rows at 90 px, resets scale before dragging and records counts before input. Its output uses the v3 prefix. Do not infer a speedup across different scripts.
- [Playwright trace](write-reload-trace.zip) captures a separate functional test, including drag, resize, undo and reload. See the [five screen states](../screens).

## Reproduce and extend

Use Node 24, npm ci and npm run benchmark. For a single corrected pass use `RUNS=1 npm run benchmark`. The driver writes per-run summaries, raw frame and input samples, counts, long tasks and errors to docs/performance/runs. CULL=off or CULL=flow selects alternative modes for comparison. A normal production build always uses the shared spatial index.

Pending work includes five full corrected repetitions per scenario, matched culling comparisons, cold startup, physical presentation traces, profiler attribution, Firefox and WebKit, search latency, edge and photo fixtures, high-degree dragging, cache recovery, concurrent jobs, and Large and Extreme execution. Only the deterministic plan counts were checked at the larger sizes. No baseline delta or release claim is warranted yet.
