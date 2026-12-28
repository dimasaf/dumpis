# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: workspace.spec.ts >> write, format, drag, resize, undo, redo, pan, zoom and reload
- Location: e2e/workspace.spec.ts:26:1

# Error details

```
Error: expect(locator).toHaveText(expected) failed

Locator: locator('article[data-card]').locator('strong')
Expected: "What if it felt like an old radio?"
Timeout: 3500ms
Error: element(s) not found

Call log:
  - Expect "toHaveText" locator('article[data-card]').locator('strong') with timeout 3500ms
  - waiting for locator('article[data-card]').locator('strong')

```

```yaml
- main:
  - application:
    - group "note card":
      - article:
        - heading "Music playerWhat if it felt like an old radio?" [level=2]
        - paragraph
        - button "Resize width"
  - complementary:
    - button "Search":
      - img
      - text: Search ⌘ K
    - button "Collapse sidebar":
      - img
    - button "All thoughts":
      - img
      - text: All thoughts
    - button "Inbox":
      - img
      - text: Inbox
    - button "Quick capture":
      - img
    - button "Loose notes":
      - img
      - text: Loose notes
    - text: Ideas
    - button "Create group":
      - img
  - toolbar "Canvas tools":
    - button "Select" [pressed]:
      - img
    - button "New note":
      - img
    - button "Text label":
      - img
    - button "Add image":
      - img
    - button "Connect cards":
      - img
  - button "Zoom out":
    - img
  - button "Reset zoom": 100%
  - button "Zoom in":
    - img
  - button "Fit all":
    - img
  - button "Duplicate":
    - img
  - button "Move to group":
    - img
  - button "Connect to…":
    - img
  - button "Card color"
  - button "More actions":
    - img
  - status
```

# Test source

```ts
  1   | import { test, expect, type Page } from '@playwright/test'
  2   | const editor = '.tiptap'
  3   | const card = 'article[data-card]'
  4   | const saved = async (p: Page) => {
  5   |   await expect(p.getByText('Saving…')).toHaveCount(0)
  6   |   await expect(p.getByText('Save failed.')).toHaveCount(0)
  7   | }
  8   | async function write(p: Page, x: number, y: number, text: string) {
  9   |   await p.mouse.dblclick(x, y)
  10  |   await expect(p.locator(editor)).toBeFocused()
  11  |   await p.keyboard.type(text)
  12  |   await expect(p.locator(editor)).toHaveText(text)
  13  |   await p.keyboard.press('Escape')
  14  |   await expect(p.locator(editor)).toHaveCount(0)
  15  | }
  16  | async function drag(p: Page, x: number, y: number, dx: number, dy: number) {
  17  |   await p.mouse.move(x, y)
  18  |   await p.mouse.down()
  19  |   await p.mouse.move(x + dx, y + dy, { steps: 10 })
  20  |   await p.mouse.up()
  21  | }
  22  | test.beforeEach(async ({ page }) => {
  23  |   await page.goto('/')
  24  |   await expect(page.locator('main h1')).toBeVisible()
  25  | })
  26  | test('write, format, drag, resize, undo, redo, pan, zoom and reload', async ({ page: p }) => {
  27  |   await p.mouse.dblclick(470, 260)
  28  |   const c = p.locator(card)
  29  |   await expect(p.locator(editor)).toBeFocused()
  30  |   await p.keyboard.type('# Music player')
  31  |   await p.keyboard.press('Enter')
  32  |   await p.keyboard.press('Control+b')
  33  |   await p.keyboard.type('What if it felt like an old radio?')
  34  |   await p.keyboard.press('Escape')
> 35  |   await expect(c.locator('strong')).toHaveText('What if it felt like an old radio?')
      |                                     ^ Error: expect(locator).toHaveText(expected) failed
  36  |   await expect(c.locator('h2')).toHaveText('Music player')
  37  |   await drag(p, 495, 282, 130, 70)
  38  |   await expect.poll(async () => Math.round((await c.boundingBox())!.x)).toBe(600)
  39  |   const b = (await p.getByLabel('Resize width').boundingBox())!
  40  |   await drag(p, b.x + 6, b.y + 11, 91, 0)
  41  |   await expect(c).toHaveCSS('width', '331px')
  42  |   await p.keyboard.press('Control+z')
  43  |   await expect(c).toHaveCSS('width', '240px')
  44  |   await p.keyboard.press('Control+Shift+z')
  45  |   await expect(c).toHaveCSS('width', '331px')
  46  |   await drag(p, 1080, 200, 60, 40)
  47  |   await p.getByLabel('Zoom in').click()
  48  |   await expect(p.getByLabel('Reset zoom')).toHaveText('120%')
  49  |   await saved(p)
  50  |   const pos = await c.boundingBox()
  51  |   await p.reload()
  52  |   await expect(c).toBeVisible()
  53  |   await expect(c.locator('strong')).toHaveText('What if it felt like an old radio?')
  54  |   await expect(c.locator('h2')).toHaveText('Music player')
  55  |   await expect(c).toHaveCSS('width', '331px')
  56  |   await expect(p.getByLabel('Reset zoom')).toHaveText('120%')
  57  |   await expect.poll(async () => Math.round((await c.boundingBox())!.x)).toBe(Math.round(pos!.x))
  58  |   await expect.poll(async () => Math.round((await c.boundingBox())!.y)).toBe(Math.round(pos!.y))
  59  | })
  60  | test('editing session is one canvas undo. Rapid typing and zoom preserve focus', async ({
  61  |   page: p,
  62  | }) => {
  63  |   await write(p, 430, 250, 'A first draft')
  64  |   await p.locator(card).dblclick()
  65  |   await expect(p.locator(editor)).toBeFocused()
  66  |   await p.keyboard.press('End')
  67  |   await p.mouse.move(850, 500)
  68  |   await p.mouse.wheel(0, 380)
  69  |   await p.waitForTimeout(250)
  70  |   await expect(p.locator(editor)).toBeFocused()
  71  |   await p.keyboard.type(' of the second idea')
  72  |   await expect(p.locator(editor)).toHaveText('A first draft of the second idea')
  73  |   await p.keyboard.press('Escape')
  74  |   await p.keyboard.press('Control+z')
  75  |   await expect(p.locator(card)).toHaveText('A first draft')
  76  |   await p.keyboard.press('Control+Shift+z')
  77  |   await expect(p.locator(card)).toContainText('second idea')
  78  | })
  79  | test('text label, multiselection, group, focus and search', async ({ page: p }) => {
  80  |   await write(p, 420, 280, 'Sketch')
  81  |   await p.getByLabel('Text label').click()
  82  |   await p.mouse.click(830, 380)
  83  |   await expect(p.locator('textarea')).toBeFocused()
  84  |   await p.keyboard.type('Title')
  85  |   await p.keyboard.press('Escape')
  86  |   await p.keyboard.press('Control+a')
  87  |   await expect(p.locator('.react-flow__node.selected')).toHaveCount(2)
  88  |   await p.keyboard.press('Control+g')
  89  |   await p.getByLabel('Group name').fill('Character Design')
  90  |   await p.getByText('Save', { exact: true }).click()
  91  |   await p.locator('aside').getByText('Character Design').dblclick()
  92  |   await expect(p.getByText('Exit focus')).toBeVisible()
  93  |   await p.keyboard.press('Escape')
  94  |   await p.keyboard.press('Control+k')
  95  |   await p.getByLabel('Search thoughts').fill('Sketch')
  96  |   await p.keyboard.press('Enter')
  97  |   await expect(p.locator('.selected')).toHaveCount(1)
  98  | })
  99  | test('direct capture, draft restoration, placement and reload', async ({ page: p }) => {
  100 |   await p.goto('/capture')
  101 |   await p.getByLabel('Thought', { exact: true }).fill('Try a warmer glow')
  102 |   await saved(p)
  103 |   await p.reload()
  104 |   await expect(p.getByLabel('Thought', { exact: true })).toHaveValue('Try a warmer glow')
  105 |   await p.keyboard.press('Enter')
  106 |   await p.locator('aside').getByText('Inbox').click()
  107 |   await p.getByText('Place', { exact: true }).click()
  108 |   await expect(p.locator(card)).toContainText('Try a warmer glow')
  109 |   await saved(p)
  110 |   await p.reload()
  111 |   await expect(p.locator(card)).toHaveCount(1)
  112 |   await expect(p.locator('aside').getByText('Inbox')).toHaveText('Inbox')
  113 | })
  114 | test('branch creation and deletion are atomic', async ({ page: p }) => {
  115 |   await write(p, 400, 300, 'First')
  116 |   await p.getByTitle('Connect cards').click()
  117 |   await drag(p, 640, 329, 240, 75)
  118 |   await expect(p.locator(editor)).toBeFocused()
  119 |   await p.keyboard.type('Second')
  120 |   await p.keyboard.press('Escape')
  121 |   await expect(p.locator(card)).toHaveCount(2)
  122 |   await expect(p.locator('.react-flow__edge')).toHaveCount(1)
  123 |   await p.keyboard.press('Control+z')
  124 |   await expect(p.locator('.react-flow__edge')).toHaveCount(0)
  125 |   await expect(p.locator(card)).toHaveCount(1)
  126 | })
  127 | test('offscreen culling keeps data and one editor', async ({ page: p }) => {
  128 |   await write(p, 400, 300, 'Still here')
  129 |   await p.mouse.click(970, 500)
  130 |   await drag(p, 1000, 300, -940, 0)
  131 |   await expect(p.locator(card)).toHaveCount(0)
  132 |   await p.keyboard.press('Shift+1')
  133 |   await expect(p.locator(card)).toContainText('Still here')
  134 |   await p.locator(card).dblclick()
  135 |   await expect(p.locator(editor)).toHaveCount(1)
```