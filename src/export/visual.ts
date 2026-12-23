import {
  color,
  palette,
  title,
  type Asset,
  type Box,
  type Card,
  type RichText,
} from '../domain/model'
import { canvasScene } from '../domain/portals'
import { arrowPath, arrowSize, curvePath, project } from '../geometry/curves'
import type { Snapshot } from '../storage/backup'
import { pause, png, ruler, svg, type Drawing } from './drawing'

const paper = '#242428'
const ink = '#f1f1f3'
type Measure = (text: string, font: string) => number

// Wrap at words, falling back to individual characters for long URLs and unspaced text.
async function paragraph(
  out: Drawing[],
  measure: Measure,
  signal: AbortSignal,
  runs: RichText[],
  left: number,
  y: number,
  width: number,
  size = 16,
  heading = false,
  code = false,
) {
  const step = size + (heading || size < 16 ? 6 : 8)
  const next = () => {
    y += step
    x = left
  }
  let x = left,
    count = 0
  for (const run of runs) {
    if (run.type === 'hardBreak') {
      next()
      continue
    }
    const marked = (name: string) => run.marks?.some((m) => m.type === name)
    const font = `${marked('italic') ? 'italic ' : ''}${heading || marked('bold') ? 'bold ' : ''}${size}px ${code || marked('code') ? 'monospace' : 'sans-serif'}`
    const fill = marked('link') ? '#f0cfba' : ink
    let line = '',
      advance = 0
    function flush() {
      if (!line) return
      const baseline = y + size + 2
      out.push({ kind: 'text', x, y: baseline, text: line, font, fill, width: advance })
      if (marked('strike'))
        out.push({ kind: 'path', stroke: fill, d: `M${x} ${baseline - size / 3}h${advance}` })
      if (marked('underline') || marked('link'))
        out.push({ kind: 'path', stroke: fill, d: `M${x} ${baseline + 2}h${advance}` })
      x += advance
      line = ''
      advance = 0
    }
    function append(word: string, length: number) {
      if (x + advance + length > left + width && (line || x > left)) {
        flush()
        next()
      }
      line += word
      advance += length
    }
    for (const [word] of (run.text ?? '').matchAll(/\r\n?|\n|[^\S\r\n]{1,128}|\S{1,128}/gu)) {
      if (++count % 1024 === 0) await pause(signal)
      if (word[0] === '\n' || word[0] === '\r') {
        flush()
        next()
      } else {
        const length = measure(word, font)
        if (length <= width) append(word, length)
        else for (const c of word) append(c, measure(c, font))
      }
    }
    flush()
  }
  return y + step
}

async function layout(
  out: Drawing[],
  measure: Measure,
  signal: AbortSignal,
  card: Card,
  assets: Map<string, Asset>,
) {
  const { x, width, payload } = card
  let y = card.y + (payload.kind === 'image' ? 7 : 17)
  let blocks = 0
  async function photo(
    id: string,
    left: number,
    space: number,
    caption: string,
    ratio?: number,
    size?: number,
  ) {
    const asset = assets.get(id)
    if (!asset) throw Error('A referenced image is missing.')
    const w = Math.min(size || space, space)
    const h = w / (ratio || asset.width / asset.height)
    const scale = Math.min(w / asset.width, h / asset.height)
    const width = asset.width * scale,
      height = asset.height * scale
    out.push({
      kind: 'image',
      asset,
      x: left + (space - width) / 2,
      y: y + (h - height) / 2,
      width,
      height,
    })
    y += h
    if (caption)
      y = await paragraph(
        out,
        measure,
        signal,
        [{ text: caption }],
        left + 8,
        y + 6,
        space - 16,
        14,
      )
  }
  async function block(node: RichText, indent: number) {
    if (++blocks % 256 === 0) await pause(signal)
    const { type, attrs, content = [] } = node
    const left = x + 17 + indent,
      space = width - 34 - indent
    switch (type) {
      case 'image':
        y += 12
        await photo(
          String(attrs?.src),
          left,
          space,
          String(attrs?.alt ?? ''),
          Number(attrs?.ratio),
          Number(attrs?.width),
        )
        y += 12
        break
      case 'heading':
      case 'paragraph':
      case 'codeBlock': {
        const heading = type === 'heading'
        y = await paragraph(
          out,
          measure,
          signal,
          content,
          left,
          y,
          space,
          heading ? 20 : 16,
          heading,
          type === 'codeBlock',
        )
        if (heading) y += 8
        break
      }
      case 'blockquote': {
        const start = y
        for (const child of content) await block(child, Math.min(indent + 10, width - 80))
        out.push({ kind: 'path', stroke: '#b5b5be', d: `M${left} ${start}V${y}` })
        break
      }
      case 'taskList':
      case 'orderedList':
      case 'bulletList': {
        let index = Number(attrs?.start ?? 1)
        for (const item of content) {
          const marker =
            type === 'orderedList'
              ? `${index++}.`
              : type === 'bulletList'
                ? '•'
                : item.attrs?.checked
                  ? '☑'
                  : '☐'
          const end = await paragraph(out, measure, signal, [{ text: marker }], left, y, space)
          const offset = Math.max(22, measure(marker, '16px sans-serif') + 6)
          if (offset + 46 > space) y = end
          await block(item, offset + 46 > space ? indent : indent + offset)
        }
        break
      }
      default:
        for (const child of content) await block(child, indent)
    }
  }
  if (payload.kind === 'image') {
    await photo(payload.assetId, x + 7, width - 14, payload.caption, payload.ratio)
    return y + 7 - card.y
  }
  if (payload.kind === 'note') await block(payload.doc, 0)
  else y = await paragraph(out, measure, signal, [{ text: title(payload) }], x + 17, y, width - 34)
  return y + 17 - card.y
}

export async function visual(
  data: Snapshot,
  canvasId: string,
  heights: Record<string, number>,
  format: 'png' | 'svg',
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted()
  if (!data.graph.canvases[canvasId]) throw Error('This canvas no longer exists.')
  const scene = canvasScene(data.graph, canvasId)
  const assets = new Map(data.assets.map((asset) => [asset.id, asset]))
  const measure = ruler(),
    boxes = new Map<string, Box>()
  const edges: Drawing[] = [],
    labels: Drawing[] = [],
    cards: Drawing[] = []
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  function include(x: number, y: number) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  let count = 0
  for (const id in scene.nodes) {
    if (++count % 128 === 0) await pause(signal)
    const card = scene.nodes[id]
    const { x, y } = card
    const width = Math.max(80, card.width)
    const fill = palette[color(card, scene.groups[card.groupId ?? ''])][1]
    const box = { kind: 'rect' as const, x, y, width, height: 0, fill, radius: 10 }
    if (card.payload.kind !== 'text') cards.push(box)
    const needed = await layout(
      cards,
      measure,
      signal,
      width === card.width ? card : { ...card, width },
      assets,
    )
    box.height = Math.max(58, heights[id] ?? 0, needed)
    boxes.set(id, box)
    include(x, y)
    include(x + width, y + box.height)
  }
  if (!boxes.size) throw Error('Add something to this canvas before exporting an image.')
  for (const id in scene.edges) {
    if (++count % 128 === 0) await pause(signal)
    const line = scene.edges[id]
    const { a, b, c, d, minX, minY, maxX, maxY } = project(
      line,
      boxes.get(line.sourceId)!,
      boxes.get(line.targetId)!,
    )
    include(minX, minY)
    include(maxX, maxY)
    edges.push({
      kind: 'path',
      stroke: '#85858b',
      d: curvePath(a, b, c, d),
    })
    if (line.direction !== 'none') {
      const size = arrowSize(Math.hypot(d.x - a.x, d.y - a.y), line.direction === 'both')
      if (size >= 2) {
        const end = arrowPath(d, c, b, a, size)
        if (end) edges.push({ kind: 'path', stroke: '#aaaab0', d: end })
        if (line.direction === 'both') {
          const start = arrowPath(a, b, c, d, size)
          if (start) edges.push({ kind: 'path', stroke: '#aaaab0', d: start })
        }
      }
    }
    if (line.label) {
      const width = Math.min(300, Math.ceil(measure(line.label, '12px sans-serif')) + 1) + 14
      const x = (a.x + 3 * b.x + 3 * c.x + d.x) / 8 - width / 2
      const mid = (a.y + 3 * b.y + 3 * c.y + d.y) / 8
      const rect = { kind: 'rect' as const, x, y: mid, width, height: 0, fill: paper, radius: 4 }
      const start = labels.length
      labels.push(rect)
      rect.height =
        (await paragraph(
          labels,
          measure,
          signal,
          [{ text: line.label }],
          x + 7,
          3,
          width - 14,
          12,
        )) + 3
      rect.y -= rect.height / 2
      for (let i = start + 1; i < labels.length; i++) {
        const op = labels[i]
        if (op.kind === 'text') op.y += rect.y
      }
      include(x, rect.y)
      include(x + width, rect.y + rect.height)
    }
  }
  const box = {
    x: left - 32,
    y: top - 32,
    width: Math.ceil(right - left) + 64,
    height: Math.ceil(bottom - top) + 64,
  }
  if (!Number.isFinite(box.width + box.height)) throw Error('The canvas is too large to export.')
  const background: Drawing = { kind: 'rect', ...box, fill: paper, radius: 0 }
  signal.throwIfAborted()
  return (format === 'svg' ? svg : png)(box, [[background], edges, labels, cards], signal)
}
