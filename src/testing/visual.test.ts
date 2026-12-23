import { expect, test } from 'vitest'
import { base, emptyGraph, note, type Payload } from '../domain/model'
import { visual } from '../export/visual'
import type { Snapshot } from '../storage/backup'

function board() {
  const graph = emptyGraph()
  const data: Snapshot = {
    graph,
    rootCanvasId: 'root',
    lastCanvasId: 'root',
    assets: [],
    captures: [],
  }
  graph.canvases.root = {
    ...base('space', 'root'),
    table: 'canvases',
    name: 'Root',
    parentPortalId: null,
    viewport: { tx: 100, ty: 100, zoom: 0.1 },
  }
  function card(id: string, x: number, payload: Payload, canvasId = 'root') {
    graph.nodes[id] = {
      ...base('space', id),
      table: 'nodes',
      canvasId,
      x,
      y: -50,
      width: 240,
      payload,
    }
  }
  return { data, graph, card }
}

const signal = new AbortController().signal

test('exports the whole current canvas with portal endpoints, safe text and no child content', async () => {
  const { data, graph, card } = board()
  graph.canvases.child = { ...graph.canvases.root, id: 'child', parentPortalId: 'portal' }
  card('portal', 9000, { kind: 'portal', childCanvasId: 'child', title: 'Nested' })
  card('private', 20, note('Only inside child'), 'child')
  card('source', -400, {
    kind: 'note',
    doc: {
      type: 'doc',
      content: [
        { type: 'heading', content: [{ type: 'text', text: '</text><script>&\u0000' }] },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'First',
              marks: [{ type: 'link', attrs: { href: 'https://example.com/' } }],
            },
            { type: 'hardBreak' },
            { type: 'text', text: 'Second', marks: [{ type: 'italic' }] },
          ],
        },
      ],
    },
  })
  graph.nodes.source.colorOverride = 1
  graph.edges.edge = {
    ...base('space', 'edge'),
    table: 'edges',
    canvasId: 'root',
    sourceId: 'source',
    targetId: 'private',
    sourceSide: 'right',
    targetSide: 'left',
    direction: 'both',
    label: 'safe & sound',
  }
  const file = await visual(data, 'root', { source: 58 }, 'svg', signal)
  expect(file.type).toBe('image/svg+xml')
  const svg = await file.text()
  expect(svg).toContain('Nested')
  expect(svg).not.toMatch(/Only inside child|<script|foreignObject|example\.com/)
  expect(svg).toContain('&lt;/text&gt;&lt;script&gt;&amp;�')
  expect(svg).toContain('safe &amp; sound')
  expect(svg).toContain('#59483F')
  expect(svg).toMatch(/font:italic [^>]*>Second/)
  expect(svg.match(/stroke="#aaaab0"/g)).toHaveLength(2)
  expect(svg).toMatch(/<path d="M-160 [^"<>]+ 9000 [^"]+"/)
})

test('keeps original image bytes and both captions without duplicating the attachment', async () => {
  const { data, card } = board()
  const bytes =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const original = new Blob([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], {
    type: 'image/png',
  })
  data.assets.push({
    ...base('space', 'photo'),
    original,
    mime: original.type,
    bytes: original.size,
    width: 1,
    height: 1,
    sizes: {},
    alt: '',
  })
  card('image', 0, { kind: 'image', assetId: 'photo', ratio: 1, caption: 'Standalone' })
  card('note', 500, {
    kind: 'note',
    doc: { type: 'doc', content: [{ type: 'image', attrs: { src: 'photo', alt: 'Embedded' } }] },
  })
  const svg = await (await visual(data, 'root', {}, 'svg', signal)).text()
  expect(svg).toContain(`data:image/png;base64,${bytes}`)
  expect(svg.match(/<image /g)).toHaveLength(1)
  expect(svg.match(/<use /g)).toHaveLength(2)
  expect(svg).toContain('Standalone')
  expect(svg).toContain('Embedded')
  data.assets[0].mime = 'image/svg+xml'
  await expect(visual(data, 'root', {}, 'svg', signal)).rejects.toThrow('Unsupported image')
})

test('wraps long labels without dropping lines and cancels before encoding', async () => {
  const { data, card } = board()
  const value = 'abc'.repeat(200)
  card('text', 0, { kind: 'text', value: `${value}\nLast line` })
  const svg = await (await visual(data, 'root', {}, 'svg', signal)).text()
  const lines = [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)]
  expect(lines.map((line) => line[1]).join('')).toBe(`${value}Last line`)
  expect(lines.at(-1)?.[1]).toBe('Last line')
  const controller = new AbortController()
  controller.abort()
  await expect(visual(data, 'root', {}, 'png', controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  })
})
