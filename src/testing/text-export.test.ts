import { unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { base, emptyGraph, uid } from '../domain/model'
import { textExport } from '../export/text'
import type { Snapshot } from '../storage/backup'

function workspace(): Snapshot {
  const w = uid(),
    graph = emptyGraph(),
    root = uid(),
    child = uid(),
    portal = uid(),
    photo = uid()
  const viewport = { tx: 0, ty: 0, zoom: 1 }
  graph.canvases[root] = {
    ...base(w, root),
    table: 'canvases',
    viewport,
    name: 'Home',
    parentPortalId: null,
  }
  graph.canvases[child] = {
    ...base(w, child),
    table: 'canvases',
    viewport,
    name: '../Notes',
    parentPortalId: portal,
  }
  const position = { x: 0, y: 0, width: 200 }
  graph.nodes[portal] = {
    ...base(w, portal),
    ...position,
    table: 'nodes',
    canvasId: root,
    payload: { kind: 'portal', childCanvasId: child, title: 'Notes' },
  }
  const group = uid(),
    card = uid(),
    link = uid(),
    edge = uid(),
    item = uid()
  graph.groups[group] = {
    ...base(w, group),
    table: 'groups',
    canvasId: child,
    name: 'Research',
    palette: 1,
    mainNodeId: card,
    order: 0,
  }
  graph.nodes[card] = {
    ...base(w, card),
    ...position,
    table: 'nodes',
    canvasId: child,
    groupId: group,
    payload: {
      kind: 'note',
      doc: {
        type: 'doc',
        content: [
          {
            type: 'taskList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: true },
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Check', marks: [{ type: 'bold' }] }],
                  },
                ],
              },
            ],
          },
          { type: 'image', attrs: { src: photo, alt: 'Embedded' } },
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: '<script>![x](https://example.com)' },
              {
                type: 'text',
                text: 'Unsafe',
                marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
              },
            ],
          },
        ],
      },
    },
  }
  graph.nodes[link] = {
    ...base(w, link),
    ...position,
    table: 'nodes',
    canvasId: child,
    payload: { kind: 'link', title: 'More', url: 'https://example.org/(here)' },
  }
  graph.edges[edge] = {
    ...base(w, edge),
    table: 'edges',
    canvasId: child,
    sourceId: card,
    targetId: link,
    sourceSide: 'right',
    targetSide: 'left',
    direction: 'forward',
    label: 'See also',
  }
  graph.inbox[item] = {
    ...base(w, item),
    table: 'inbox',
    payload: { kind: 'image', assetId: photo, caption: 'Inbox photo', ratio: 1 },
  }
  const original = new Blob([new Uint8Array(256 * 1024), 'end'], { type: 'image/png' })
  const asset = {
    ...base(w, photo),
    original,
    sizes: { 128: new Blob(['preview']) },
    mime: original.type,
    bytes: original.size,
    width: 40,
    height: 40,
    alt: 'Reference',
  }
  return {
    graph,
    rootCanvasId: root,
    lastCanvasId: child,
    assets: [asset],
    captures: [{ captureId: uid(), itemId: item, createdAt: asset.createdAt }],
    draft: { id: uid(), target: '', text: 'Private', image: { ...asset, id: uid() } },
  }
}

it('exports the complete graph and metadata without binaries, draft or capture receipts', async () => {
  const data = workspace()
  const file = await textExport(data, 'json', new AbortController().signal)
  const metadata: Partial<(typeof data.assets)[number]> = { ...data.assets[0] }
  delete metadata.original
  delete metadata.sizes
  expect(JSON.parse(await file.text())).toStrictEqual({
    schemaVersion: 1,
    graph: data.graph,
    rootCanvasId: data.rootCanvasId,
    lastCanvasId: data.lastCanvasId,
    assets: [metadata],
  })
})

it('links canvases and unplaced captures to one unchanged original and escapes untrusted Markdown', async () => {
  const data = workspace()
  const edge = Object.values(data.graph.edges)[0]
  const cross = uid()
  data.graph.edges[cross] = {
    ...edge,
    id: cross,
    canvasId: data.rootCanvasId,
    sourceId: data.graph.canvases[data.lastCanvasId].parentPortalId!,
  }
  const file = await textExport(data, 'markdown', new AbortController().signal)
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const page = `canvas-${data.lastCanvasId}.md`,
    image = `attachments/${data.assets[0].id}.png`
  expect(Object.keys(files).sort()).toEqual(['README.md', 'Unplaced.md', page, image].sort())
  const decode = new TextDecoder()
  expect(decode.decode(files['README.md'])).toContain(`[Notes](${page})`)
  expect(decode.decode(files['README.md'])).toContain('[Unplaced](Unplaced.md)')
  expect(decode.decode(files['README.md'])).toContain(
    `[Card 1](#card-1) → [Card 2](${page}#card-2)`,
  )
  const child = decode.decode(files[page])
  expect(child).toContain('- [x] **Check**')
  expect(child).toContain('Research (main)')
  expect(child).toContain('[Card 1](#card-1) → [Card 2](#card-2): See also')
  expect(child).toContain('[More](https://example.org/%28here%29)')
  expect(child).not.toMatch(/javascript:|<script>|!\[x\]/)
  expect(child).toContain(`![Embedded](${image})`)
  expect(decode.decode(files['Unplaced.md'])).toContain(`![Inbox photo](${image})`)
  expect(
    Buffer.from(files[image]).equals(Buffer.from(await data.assets[0].original.arrayBuffer())),
  ).toBe(true)
  for (const name of ['README.md', 'Unplaced.md', page]) {
    const text = decode.decode(files[name])
    expect(text).not.toContain('Private')
    expect(text).not.toContain(data.captures[0].captureId)
  }
})

it('rejects path traversal and cancels in-progress work without producing a partial export', async () => {
  const data = workspace(),
    controller = new AbortController()
  const pending = textExport(data, 'markdown', controller.signal)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  await expect(textExport(data, 'json', controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  })
  data.assets.push({ ...data.assets[0], id: '../outside' })
  await expect(textExport(data, 'markdown', new AbortController().signal)).rejects.toThrow(
    'reference',
  )
})
