# dumpis

**dumpis** is a local-first spatial notebook for desktop browsers. Double-click the canvas to start writing, drop in images and draw connections between ideas. No account required. This is a development build.

**New guest notebooks last for one tab session.** Reloading that tab keeps your work. A fresh guest tab starts empty. Before closing, choose **Export ZIP** or, on an account-enabled host, **Sign in & save** and wait for **Synced**. Keep a ZIP for unsent drafts. Existing local notebooks still reopen in the same browser profile and origin; signing in does not upload them automatically.

## Serendipity

Hold **S** over a card or with one card selected. To keep the suggestions open, choose **Serendipity** on the card toolbar.

![Serendipity connecting a music player note to an Echo, a Bridge and a Wildcard](docs/screens/1024-serendipity.png)

An **Echo** shares a word, connection or similar image color with your card, or brings back an older thought. A **Bridge** crosses groups or canvases. A **Wildcard** favors distant, unexpected cards.

Choose **Shuffle**, scroll or press **← / →** to cycle through alternatives. Use a suggestion’s arrow to visit its original. To write a thought that connects the pair, drag a suggestion onto your starting card or Tab to **Combine** and press Enter. Leaving the new thought empty discards it. Undo removes the finished thought and both connections together.

Release **S** in hold mode, press Esc or choose **Close Serendipity** to dismiss. Serendipity also closes when the window loses focus.

Suggestions come from placed cards, including subcanvases, not Unplaced. You may see fewer than three. Matching runs entirely on your device, without AI or uploads. It uses shared words, connections, groups, edit dates and positions. For image cards, it can also compare average colors of previews already loaded in this workspace.

## Run

Use Bun 1.4.5 for packages and scripts. Keep Node 24 installed for the development tools.

```sh
bun install --frozen-lockfile
bun run dev
```

Open the URL printed by Vite. Use the same browser profile and origin each time. A change of hostname, protocol or port gives the application a different IndexedDB database. Use HTTPS or localhost for Web Crypto.

## Try it

1. Double-click a blank spot. Type a heading using `# `, press Enter, then type the body. Try `- ` and `[] ` for lists. Esc ends editing.
2. Drag a card to move it. Select it and drag the short handle near the bottom of its right edge to resize it. The dots at the side midpoints start connections. Drag one onto a card or into empty space.
3. Drag the background to pan. Scroll to zoom. Use Shift + drag to select an area. Press F to frame the selection or Shift + 1 for all notes.
4. Press Ctrl / Cmd + G to group a selection. Double-click a group in the sidebar to focus. Esc returns. Ctrl / Cmd + K opens search. Press ? on the canvas for shortcuts.
5. Let the local save finish and reload **the same tab**. The workspace, camera, sidebar preference and unsent capture draft return. Undo and redo do not.
6. Open `/capture` or press Ctrl / Cmd + Shift + Space. Type a thought or URL, or paste or attach an image. Enter sends it to Unplaced. To route it to a group, type `#`, choose with ↑ / ↓, press Enter to accept and Enter again to save. Shift + Enter adds a line. Esc closes suggestions first, then keeps the draft for later. Choose **Place** in Unplaced to move an item onto the canvas.
7. Choose **Attach image** while editing a note to insert a local file at the cursor. Use **Remove image from note** on the image to remove it while editing. You can also paste an image into a note or onto the canvas. Select an image card and choose **Edit caption** or **Move into note…**. Select a note with images and choose **Manage images** to change the width or caption, or **Move to canvas**. Double-click an image to view the original; Esc closes it. Moving an image reuses its local file.
8. Click a connection to label it, change the arrow direction or remove the line. When merging an image into an existing note, its connections follow it. A direct line between the two disappears. Undo restores the card and its lines together.
9. Drag a card onto a sidebar group to change its membership without moving it. Drag groups to reorder them or focus a group button and press Alt/Option + ↑ or ↓. Press F2 to rename it. **More actions → Set as main** makes a card blue by default. Notes with checklists default to yellow, including main notes. Manual card colors take precedence; **Reset color** restores the automatic color.
10. Select cards, choose **More actions → Move to subcanvas** and give it a name. Double-click the portal to enter. Use the breadcrumb to return to any parent, or Esc to step back after closing editing, selection or focus. **Unpack** returns the contents to the parent. A connection made directly to the portal keeps a named text endpoint.
11. Choose **Search** in the canvas toolbar or press Ctrl / Cmd + K. Before you type, Search shows actions with their keyboard shortcuts. Results include text, image captions, link destinations, groups, connections, portals and Unplaced items across the workspace. Use ↑ / ↓ and Enter to open a result. Selecting a hidden result opens its canvas and clears filters.

12. Drag near another card to align edges, centers or gaps. Hold Alt / Option for free movement. Select two or more cards and choose **More actions → Tidy up** or search for **Tidy up**. Flow follows connections left to right, Tree starts from the main idea and Grid uses reading order. Undo restores the whole selection.
13. Use **Hide controls** or **Show controls** in Search, or press H. Controls also fade after four seconds of inactivity; move the pointer or press a key to bring them back. Press M for the minimap. Click a point or use the arrow keys on the map to move there. Hold Z for an overview, point where you want to go and release Z. Esc cancels. Use **Previous view** and **Next view** in Search, or Ctrl / Cmd + [ and ], to retrace camera moves without undoing edits. Camera history is per canvas and lasts until reload.

## Accounts and sync

On a [self-hosted server](docs/05-Accounts-and-Sync.md#self-hosting), sign in with verified email and password or Google if configured. Keep the guest tab open through verification and upload. **Sign in & save** adds this tab’s work as a separate workspace. If the transfer fails, retry or export a ZIP before closing.

Use **Account and sync → Workspace** to switch notebooks. **Upload local notebook** copies an existing notebook into the account and leaves the original on this device.

**Saved on this device** is not **Synced**. Offline edits wait for reconnection. Turning off sync keeps your local copy and stops transfers on this device; it does not delete the server copy. Before signing out, finish syncing or export any work you want to keep, including drafts.

To delete **all** account workspaces and originals, export each workspace you want to keep first. Choose **Delete account**, sign in again as the same user, type `DELETE` and confirm within five minutes. This revokes sessions and removes live data immediately. External backups follow the host’s retention policy.

## Offline and recovery

Use `bun run build` followed by `bun run preview` to try offline mode. The development server does not install the offline cache. Open **Backup and restore** next to **Ungrouped notes**, or find it with Ctrl / Cmd + K. Wait for **Available offline** before disconnecting. Both `/` and `/capture` can then reopen on the same origin. Close all tabs after saves finish to pick up a waiting update.

- **Export ZIP** saves the workspace, Unplaced, original images and any unsent draft. Keep a copy outside the browser. It is not encrypted. Guest snapshots and restored guest workspaces share the tab’s lifetime; offline readiness does not make them permanent.
- **Choose backup…** checks the ZIP and shows counts without changing the current workspace. Review them, then choose **Restore** to open the restored copy. Use **Return to previous workspace** to switch back. Save any work in other tabs first, and reload them after the switch.
- Keep the exported ZIP intact. Version 1 accepts unmodified archives up to 256 MiB, 32 MiB per JSON file and 10,000 images. Allow extra local space for the restored copy and previews. Restore is not a merge.
- If a group disappears during capture, choose **Use Unplaced** and save. If storage fills up, keep the tab open, free space and retry. Rescue JSON does not include image bytes.

## Snapshots and content exports

Open **Backup and restore**. After the first saved content change each local day, dumpis keeps a snapshot for that workspace, up to seven days with changes. Opening a blank note alone does not save a snapshot. Choose **Review snapshot** to inspect counts and the date, then **Restore** to switch to a separate copy. Choose **Return to previous workspace** to roll back. Earlier snapshots stay with the original workspace. If storage is full, a snapshot can fail even though the edit was saved. Keep an external **Export ZIP** backup.

The four content exports are **not restorable backups**. They omit unsent drafts. They run locally; cancel a running export from the canvas.

- **JSON** includes the workspace graph, Unplaced and image metadata without image bytes.
- **Markdown** downloads a `.md.zip`. Extract it before opening `README.md`. Keep the canvas files, `Unplaced.md` and `attachments/` together so links and original images work.
- **PNG** and **SVG** show the whole current canvas, including offscreen cards, without controls. A focused group does not limit the export. Fonts, wrapping and spacing may differ. PNG scales down to at most 8,192 pixels per side and 16 million pixels total. SVG embeds local images and preserves scalable text and shapes.

## Checks and static deployment

```sh
bun run typecheck
bun run lint
bun run test
bun run build
bunx playwright install chromium
bun run e2e
bun run preview
```

Use `bun run test` to run Vitest, not Bun's built-in `bun test`. If a system Chromium is available at `/usr/bin/chromium`, the test runner uses it. The browser suite starts a preview on port 4174 and refreshes screenshots in [docs/screens](docs/screens). Use `bun run e2e --trace on` for local traces. View the saved interaction trace with `bunx playwright show-trace docs/performance/write-reload-trace.zip`.

For guest and existing local use only, deploy `dist/` to the root of an HTTPS static host. Rewrite `/capture` to `/index.html` with HTTP 200. A redirects file is included for hosts that honor it. For other hosts configure the same fallback. Never open the HTML via file URLs.

For accounts, follow the [self-hosting guide](docs/05-Accounts-and-Sync.md#self-hosting). One Bun application serves the UI and API against your existing PostgreSQL instance. The guide covers Docker, local development, Google sign-in, mail delivery and database recovery.

## Performance

```sh
bun run benchmark
SIZES=Small LAYOUTS=spread RUNS=1 DURATION=1000 bun run benchmark
```

The first command builds in benchmark mode, runs a warm-up and five samples per Small and Medium layout in Chromium on port 4185, and writes JSON under `docs/performance/runs/`. The second is a short smoke test. Set `SIZES` to a comma-separated subset of Small, Medium, Large and Extreme, `LAYOUTS` to spread or dense, and `CULL` to tree, flow or off. Each run uses a fresh, isolated browser context. Text is the default. Add `MEDIA=1` for groups, curves, embedded and standalone references. Use a new `RESULTS` directory for each batch to avoid replacing samples. Run `bun run build` again before deployment. See [measurements and caveats](docs/performance/benchmark-results.md).

Run `bun run benchmark:search` for five measured search runs per size and layout with media. Each fresh workspace gets 20 queries after index warm-up. `SIZES`, `LAYOUTS`, `RUNS` and `RESULTS` also apply. Run `bun run build` afterwards.

`M4=1 RESULTS="$(mktemp -d)" bun run benchmark` adds cold-open diagnostics, Quick Capture, search and three image navigation loops. It defaults to all four media sizes and both layouts. For a quick run, also set `SIZES=Small LAYOUTS=spread RUNS=1 DURATION=500`. Rebuild normally before testing offline behavior.

`RESULTS="$(mktemp -d)" bun run benchmark:m5` exercises overview and dragging during layout work. `SIZES` and `LAYOUTS` select cases. Run `bun run build` afterwards.

`RESULTS="$(mktemp -d)" bun run benchmark:m6` repeats the media matrix with the minimap on during canvas gestures and a Markdown export started just before pan. Use `SIZES=Small LAYOUTS=spread RUNS=1 DURATION=1000` for a smoke run. Rebuild with `bun run build` afterwards.

## Local data and limitations

Clearing site data, using private browsing or losing the profile can erase local work, including pending edits, snapshots and the offline cache. Closing a guest tab is not secure erasure: browser session restore may reopen it. Opening a saved external link navigates to that destination.

Guest and existing local content stay on the device unless you choose to transfer them. Sync sends account workspace content and original images to the host. It is not end-to-end encrypted. Read the [privacy and storage limits](docs/05-Accounts-and-Sync.md#privacy-and-storage-limits) before opting in.

Read the [progress report](docs/implementation-status.md), [architecture decisions](docs/architecture-decisions.md) and [roadmap](docs/04-Development-Roadmap.md) for scope.

## License

[MIT](LICENSE) © 2026 dumpis contributors.
