# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: workspace.spec.ts >> checklist, bullet, italic, inline code, strike and link round trip
- Location: e2e/workspace.spec.ts:137:1

# Error details

```
Error: expect(locator).toHaveText(expected) failed

Locator: locator('article[data-card]').locator('em')
Expected: "Italic"
Timeout: 3500ms
Error: element(s) not found

Call log:
  - Expect "toHaveText" locator('article[data-card]').locator('em') with timeout 3500ms
  - waiting for locator('article[data-card]').locator('em')

```

```yaml
- main:
  - application:
    - group "note card":
      - article:
        - paragraph:
          - link "Italic Code Strike Radio":
            - /url: https://example.org
        - list:
          - listitem:
            - paragraph: List
        - list:
          - listitem:
            - checkbox
            - paragraph: Check me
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
  - status
```

# Test source

```ts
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
  136 | })
  137 | test('checklist, bullet, italic, inline code, strike and link round trip', async ({ page: p }) => {
  138 |   await p.mouse.dblclick(460, 220)
  139 |   await expect(p.locator(editor)).toBeFocused()
  140 |   for (const [shortcut, text] of [
  141 |     ['Control+i', 'Italic'],
  142 |     ['Control+e', 'Code'],
  143 |     ['Control+Shift+s', 'Strike'],
  144 |   ]) {
  145 |     await p.keyboard.press(shortcut)
  146 |     await p.keyboard.type(text)
  147 |     await p.keyboard.press(shortcut)
  148 |     await p.keyboard.type(' ')
  149 |   }
  150 |   await p.keyboard.type('Radio')
  151 |   await p.keyboard.press('Control+Shift+ArrowLeft')
  152 |   p.once('dialog', (d) => d.accept('https://example.org'))
  153 |   await p.keyboard.press('Control+k')
  154 |   await p.keyboard.press('End')
  155 |   await p.keyboard.press('Enter')
  156 |   await p.keyboard.type('- List')
  157 |   await p.keyboard.press('Enter')
  158 |   await p.keyboard.press('Enter')
  159 |   await p.keyboard.type('[] Check me')
  160 |   await p.keyboard.press('Escape')
  161 |   await saved(p)
  162 |   await p.reload()
  163 |   const c = p.locator(card)
> 164 |   await expect(c.locator('em')).toHaveText('Italic')
      |                                 ^ Error: expect(locator).toHaveText(expected) failed
  165 |   await expect(c.locator('code')).toHaveText('Code')
  166 |   await expect(c.locator('s')).toHaveText('Strike')
  167 |   await expect(c.locator('a')).toHaveAttribute('href', 'https://example.org')
  168 |   await expect(c.locator('input[type=checkbox]')).toHaveCount(1)
  169 |   await expect(c.locator('li').first()).toHaveText('List')
  170 | })
  171 | test('IME composition and a pointer pan retain the editor and caret', async ({ page: p }) => {
  172 |   await p.mouse.dblclick(520, 290)
  173 |   await expect(p.locator(editor)).toBeFocused()
  174 |   const client = await p.context().newCDPSession(p)
  175 |   await client.send('Input.imeSetComposition', {
  176 |     text: 'こんにちは',
  177 |     selectionStart: 5,
  178 |     selectionEnd: 5,
  179 |   })
  180 |   await client.send('Input.insertText', { text: 'こんにちは' })
  181 |   await expect(p.locator(editor)).toHaveText('こんにちは')
  182 |   await drag(p, 1050, 490, 75, 40)
  183 |   await expect(p.locator(editor)).toBeFocused()
  184 |   await p.keyboard.type('!')
  185 |   await expect(p.locator(editor)).toHaveText('こんにちは!')
  186 | })
  187 | test('file selection stores original bytes and a standalone preview', async ({ page: p }) => {
  188 |   const bytes = await p.screenshot({ clip: { x: 25, y: 25, width: 600, height: 400 } })
  189 |   await p
  190 |     .locator('.tools input')
  191 |     .setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: bytes })
  192 |   await expect(p.locator('article img')).toBeVisible()
  193 |   await saved(p)
  194 |   await p.reload()
  195 |   await expect(p.locator('article img')).toBeVisible()
  196 |   await p.locator('article img').dblclick()
  197 |   await expect(p.locator('dialog img')).toHaveJSProperty('naturalWidth', 600)
  198 |   await p.keyboard.press('Escape')
  199 |   await expect(p.locator('dialog')).toHaveCount(0)
  200 | })
  201 | test('quota failure keeps a draft and supports retry', async ({ page: p }) => {
  202 |   await p.evaluate(() => {
  203 |     const put = IDBObjectStore.prototype.put
  204 |     IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
  205 |       if (this.name === 'nodes') {
  206 |         IDBObjectStore.prototype.put = put
  207 |         throw new DOMException('storage full', 'QuotaExceededError')
  208 |       }
  209 |       return put.apply(this, args)
  210 |     }
  211 |   })
  212 |   await write(p, 480, 260, 'Do not lose this')
  213 |   await expect(p.getByText('Retry', { exact: true })).toBeVisible()
  214 |   await expect(p.locator(card)).toHaveText('Do not lose this')
  215 |   await p.getByText('Retry', { exact: true }).click()
  216 |   await expect(p.getByText('Saved locally')).toBeVisible()
  217 |   await p.reload()
  218 |   await expect(p.locator(card)).toHaveText('Do not lose this')
  219 | })
  220 | test('two tabs keep both edits as independent notes', async ({ page: p, context }) => {
  221 |   await write(p, 420, 360, 'Base')
  222 |   await saved(p)
  223 |   const second = await context.newPage()
  224 |   await second.goto('/')
  225 |   await second.locator(card).dblclick()
  226 |   await expect(second.locator(editor)).toBeFocused()
  227 |   await p.locator(card).dblclick()
  228 |   await expect(p.locator(editor)).toBeFocused()
  229 |   await p.keyboard.press('End')
  230 |   await p.keyboard.type(' one')
  231 |   await p.keyboard.press('Escape')
  232 |   await saved(p)
  233 |   await second.keyboard.press('End')
  234 |   await second.keyboard.type(' two')
  235 |   await second.keyboard.press('Escape')
  236 |   await second.getByText('Save conflict copy').click()
  237 |   await expect(second.locator(card)).toHaveCount(2)
  238 |   await expect(second.getByText('Base one')).toBeVisible()
  239 |   await expect(second.getByText('Base two')).toBeVisible()
  240 | })
  241 | 
  242 | test('Shift marquee selects the enclosed cards and undo restores both', async ({ page: p }) => {
  243 |   await write(p, 400, 240, 'Left')
  244 |   await write(p, 800, 360, 'Right')
  245 |   await p.keyboard.down('Shift')
  246 |   await drag(p, 345, 185, 800, 310)
  247 |   await p.keyboard.up('Shift')
  248 |   await expect(p.locator('.react-flow__node.selected')).toHaveCount(2)
  249 |   await p.keyboard.press('Delete')
  250 |   await expect(p.locator(card)).toHaveCount(0)
  251 |   await p.keyboard.press('Control+z')
  252 |   await expect(p.locator(card)).toHaveCount(2)
  253 | })
  254 | 
  255 | test('clipboard images stay inside notes and pasted scripts are filtered', async ({ page: p }) => {
  256 |   await p.mouse.dblclick(500, 240)
  257 |   await expect(p.locator(editor)).toBeFocused()
  258 |   await p.locator(editor).evaluate(async (el) => {
  259 |     const transfer = new DataTransfer()
  260 |     transfer.setData(
  261 |       'text/html',
  262 |       '<p><strong>Hello</strong><img src="https://example.invalid/file.png"><a href="javascript:alert(1)">World</a></p>',
  263 |     )
  264 |     el.dispatchEvent(
```