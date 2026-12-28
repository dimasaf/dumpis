# Design System · Personal idea canvas

**Desktop web · English edition** | [PRD](01-PRD.md) · [Technical Specification](03-Technical-Specification.md)

Keep the user’s notes at the center of the experience. Omit logos, wordmarks, decorative asterisks, taglines and empty header space. Start the sidebar with Search. Use color to identify groups and show interaction states. Preserve the original colors of attachments.

## Five reference screens

Image links point to the `mockups/` folder in the ZIP. Follow the composition of each mockup and use the CSS dimensions below to keep controls consistent across screens. The measurements and motion timings are proposed implementation values.

### 01 · Main Canvas

![Canvas with three idea groups and a floating sidebar](mockups/01-main.png)

Keep the sidebar at the bottom left as the camera moves, aligned with the separate canvas tools and zoom controls when space allows. Show save status in the top-right corner. Give the sidebar dock, canvas toolbar and zoom controls the same 50 px height. Put Search in the canvas toolbar and the collapse button in the sidebar dock. In the panel above that dock, show All thoughts, Unplaced with a count when nonempty, Loose notes, a divider and the Ideas heading with a plus button. Give each group a colored dot and highlight the active row. Hovering over a group highlights its members. Position the unframed group label 4 px above the upper-left corner of its main note, or above the first member when no main note is set.

### 02 · Focus Mode

![Music Player in Focus Mode with the UI exploration subcanvas card](mockups/02-focus.png)

Double-clicking a group hides other groups. Place Exit focus at the top center. Preserve hidden connections. Each portal shows its name, a diagonal arrow and an item count. Show a clickable breadcrumb inside the subcanvas. Users can rename groups with F2 or the context menu.

### 03 · Quick Capture

![Quick Capture dialog with Music Player selected as the destination](mockups/03-capture.png)

Title the dialog “Quick capture”. Set a maximum width of 640 px and a minimum outer margin of 16 px. Dim and blur the background. Restore the previous sidebar state when the dialog closes.

Focus the input automatically and use “Drop a thought…” as its placeholder. The bottom row contains an attachment control, a destination selector that defaults to Unplaced and a Save button. Type `#` to choose a group. When a suggestion is active, Enter accepts it and the next Enter saves. Shift + Enter adds a line. Esc dismisses suggestions before closing the dialog. Retain an unsent draft for the next session.

### 04 · Editing

![A note with selected text, a color palette, a checklist and an embedded image](mockups/04-edit.png)

Click to select a card. Double-click its content to edit inline. Show the formatting toolbar when text is selected. The card toolbar provides color, duplicate, move to group and more actions. Mark the selected color with a check and include Reset color. Move the toolbar below the card when space above is limited. Use Attach image in the formatting toolbar to insert a local file at the cursor. Embedded images fit the content column and have a Remove image button while editing. Esc closes the image preview.

### 05 · Empty State

![Empty canvas with instructions for creating the first note](mockups/05-empty.png)

Center “What’s on your mind?” and “Double-click anywhere to start a note.” in the workspace. Hide both lines when the first item appears. Leave the group list empty. For a search with no matches, show “No thoughts found.” and a Clear search action.

## Visual tokens

| Token | Value | Use |
|---|---|---|
| canvas | `#242428` | Charcoal background with a warm tint at 2–4% opacity around groups |
| grid | White at 6% opacity, 1 px radius, 36 px spacing at 100% zoom | Move with the camera and reduce density when zooming out |
| surface | `#29292E` at 96% opacity | Panels, toolbars and dialogs |
| line | White at 9% opacity | 1 px card and panel borders |
| ink / muted | `#F1F1F3` / `#B5B5BE` | Body text and supporting text |
| active | White at 11% opacity | Selected rows and active tools |
| focus | `#E8B99D` | 1 px active card border, 2 px keyboard focus ring and Save button with dark text |
| edge | `#85858B` → `#D4D4D8` | 1.5 px Bézier curve, default to hover |
| spacing | 4, 8, 12, 16, 24, 32 px | Padding and gaps between elements |

| Color | Card fill | Group dot |
|---|---|---|
| Graphite | `#323236` | `#B5B5BE` |
| Warm Sand | `#59483F` | `#E8B99D` |
| Sage | `#414C42` | `#A9C6A8` |
| Lavender | `#463F50` | `#C6B4DB` |
| Dusty Rose | `#533F44` | `#DBA1AA` |
| Slate Blue | `#394553` | `#99B9D4` |
| Olive | `#50503E` | `#CDC37F` |
| Checklist Yellow | `#645331` | `#E9CB72` |

Main cards default to Slate Blue. Notes with checklists default to Checklist Yellow, even when they are the main card. Other cards default to Graphite. Manual card colors take precedence until the user chooses Reset color. A group's accent sets its dot color, not the card fill.

## Dimensions and motion

- **Typography.** Serve Geist Sans locally. Use 11/16 for connection labels, 12/18 for metadata, 14/20 for UI text, 15/22 for note text, 18/24 semibold for note headings and 24/32 for the empty-state heading. Each pair gives font size and line height in pixels.
- **Icons.** Use Hugeicons Stroke Rounded in the sidebar, canvas toolbar and zoom controls. Use Phosphor Light for contextual controls. Place 16 px icons inside buttons at least 32 px square. Include accessible names and tooltips.
- **Sidebar.** Set width to 232 px, inset to 24 px and corner radius to 14 px. Let content determine height up to 80vh. Only the group list scrolls. Below 900 px viewport width, start collapsed and expand as an overlay. Keep Search and Quick Capture accessible.
- **Cards.** Start at 240 px wide with a 160 px minimum, 16 px padding, a 10 px corner radius and automatic height. Show four connectors at the side midpoints on hover or focus. Use open arrowheads and a 12 px hit area along each line.
- **Toolbar.** Center Search and the selection, note, image and connection tools 20 px above the bottom edge. Place zoom out, reset and zoom in at the lower right. Move zoom controls up one row if the two sets overlap. Fade controls after four idle seconds outside dialogs and editing. Input or keyboard focus brings them back unless the user explicitly hid them.
- **Motion.** Use 150 ms hover transitions and 260 ms ease-out camera moves. Switch instantly when reduced motion is enabled. Keep screen controls the same size at every zoom level.

## Keyboard and accessibility

Mod means Command on Mac and Ctrl on other platforms. Provide menu and Search alternatives for browser-reserved shortcuts.

| Context | Commands |
|---|---|
| Canvas | Space + drag to pan, Shift + drag to select, hold Alt or Option to disable snapping |
| Organization | Mod + G to group, F2 to rename, Mod + Shift + T for Tidy Up, F to fit the selection |
| Navigation | M to toggle the minimap, hold Z for overview, Shift + 1 to fit all, Shift + 2 to fit the selection, Shift + 0 to reset zoom |
| History | Mod + [ or Mod + ] for camera history, Mod + Z to undo, Mod + Shift + Z to redo |
| Utilities | Mod + K for Search, Mod + Shift + Space for Quick Capture, Mod + backslash to toggle the sidebar |
| Editor | Mod + B for bold, Mod + I for italics, Mod + Shift + S for strikethrough, Mod + E for inline code, Mod + K for links |
| Markdown | Type `#`, `-` or `[]` followed by a space for a heading, bullet or checklist, respectively |

Route keyboard events to dialogs first, then the editor, then the canvas. Esc closes the topmost layer one at a time before leaving a subcanvas or Focus Mode. Reserve Tab for keyboard navigation. Make Hide controls available through Search.

Keep focus inside an open dialog and return it to the trigger on close. Offer Connect to… and Move to… as keyboard alternatives to dragging. Target a contrast ratio of 4.5:1 for normal text. Verify that users can identify focus and active states without relying on color alone.
