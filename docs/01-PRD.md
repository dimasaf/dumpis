# Product Requirements Document · Personal idea canvas

**Desktop web · December 23, 2026 · English edition**  
*loosely* is the internal working name. Keep the interface free of logos, product names and taglines. Use English UI copy throughout, as shown in the mockups.

## Product goal

Users can capture an unfinished thought by typing anywhere on the canvas, drawing an arrow to a detail and pasting a reference. They can start without choosing a folder or writing a title. As the workspace grows, the position of each note and its connections help users find ideas again.

**Primary user** — Someone who switches between writing, collecting visual references and developing several creative projects in a browser. A single personal workspace reopens at the last camera position. Users go straight to the canvas without a dashboard or mandatory sign-in.

## Core journey test

1. Double-click the empty canvas and type “What if it felt like an old radio?” Paste a photo of a radio into an empty area.
2. Drag a connector into empty space. Type “One dial for volume” in the new note. Connect the original idea to the photo.
3. Select all three items, create a Music Player group and choose the original question as the main idea. Verify that only the main card automatically turns Warm Sand.
4. Add a Character Design group. Click Music Player once to navigate to it, then double-click to enter Focus Mode. Press Esc and verify that the previous view returns.
5. Use Quick Capture to save “Test a warmer glow” to Music Player. Close the tab, reopen the app offline and search for “warmer”. Selecting the result moves the camera to the new note.
6. Export a ZIP backup and restore it into an empty workspace. Verify the images, content, arrows, colors, groups and positions.

## Requirements and acceptance criteria

The local MVP covers P01–P08. P09–P11 complete the productivity release. P12 is a separate, optional addition after the local release.

| ID | Requirement | Acceptance criteria |
|---|---|---|
| P01 | Freeform canvas | Double-clicking creates a note at the pointer with the cursor ready for typing. Panning, zooming, horizontal resizing, multiselection and undoing or redoing layout changes preserve note content. Reopening the app restores the camera. |
| P02 | Lightweight editor | Notes have optional titles and grow vertically with their content. Headings, bold, italics, strikethrough, inline code, links, bullets and checklists survive a reload. Users can place standalone text labels without cards. |
| P03 | References | Pasting an image while editing inserts it at the caret. Pasting on the canvas creates a standalone image with an optional caption. Users can move images between these forms, resize them proportionally and preview them full-screen. Pasting a URL on the canvas creates a link card. |
| P04 | Connections | Dragging to a card connects it. Dragging to empty space creates a branch. Connections support optional labels, one-way arrows, two-way arrows and undirected lines. Moving an endpoint or deleting a line preserves card content. |
| P05 | Groups and colors | Users can create groups with the plus button next to Ideas or from a selection, and drag items to the sidebar to group them. They can rename or reorder groups, move members and dissolve groups without losing content. Group color changes preserve manual overrides. Reset color restores automatic coloring. |
| P06 | Navigation | Search covers note content, captions, group names and connection labels. A single click frames a group and a double-click isolates it. Opening a subcanvas reveals a breadcrumb. Returning restores the parent camera and focus state. |
| P07 | Capture | Users can save text, URLs and images through the dialog or `/capture`. Items without a destination go to Inbox. Choosing a group with `#` places the item in free space in that group. Placing an Inbox item reduces its count by exactly one. |
| P08 | Local data | The app opens offline after the first online setup completes. Autosave reports its status accurately. Users can export and restore a complete ZIP without an account. Failed imports leave active data intact. |
| P09 | Arrangement | Smart snapping supports edges, centers and equal spacing. Tidy Up moves only the selection. One undo restores every affected position. |
| P10 | Orientation | The minimap starts hidden. Temporary overview, camera history and zoom-dependent detail work without changing stored content. |
| P11 | Portability | Users can export JSON, Markdown, PNG and SVG, distinguish content exports from complete backups and restore automatic local snapshots. |
| P12 | Optional sync | Sync requires explicit opt-in. Conflicts preserve both revisions. Disabling sync retains the local copy. |

## Interaction and data rules

- **Inbox** holds items without coordinates. **Loose notes** shows ungrouped items already placed on the main canvas. All thoughts returns to the main view. Selecting an Inbox search result opens the Inbox panel.
- **Main idea.** When creating a group from a selection, users choose its main idea. The proposed default is the first note selected. A group without notes may have no main idea. A note created from a connector joins the source group as a detail.
- **Groups and subcanvases.** Groups share the same space and allow connections across groups. Move to subcanvas transfers the selection into a child canvas and leaves a portal card showing the item count. Connections to outside items remain visible through the portal.
- **Save failures.** Keep the draft available and offer Retry and an emergency export. Clearing browser site data can erase local records, so users still need an external ZIP backup.
- **Web scope.** Shortcuts work while the page is active. Cross-app capture, browser extensions, collaboration, AI and long-form document editing are outside the MVP.

## Pre-release evaluation

Run five sessions with first-time users. At least four participants should create their first note within ten seconds and find an earlier idea without help. All recovery tests must pass. Record test results locally and keep note content out of analytics services.

See the [Design System](02-Design-System.md), [Technical Specification](03-Technical-Specification.md) and [Development Roadmap](04-Development-Roadmap.md).
