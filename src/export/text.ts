import { Zip, ZipPassThrough } from 'fflate'
import { isWebLink, type Payload, type RichText } from '../domain/model'
import type { Snapshot } from '../storage/backup'
import { uuid } from '../storage/validate'

function* json({ graph, rootCanvasId, lastCanvasId, assets }: Snapshot) {
  const header = JSON.stringify({ schemaVersion: 1, rootCanvasId, lastCanvasId })
  yield header.slice(0, -1) + ',"graph":{'
  let separator = ''
  for (const [table, records] of Object.entries(graph)) {
    yield separator + JSON.stringify(table) + ':{'
    separator = ''
    for (const id in records) {
      yield separator + JSON.stringify(id) + ':' + JSON.stringify(records[id])
      separator = ','
    }
    yield '}'
    separator = ','
  }
  yield '},"assets":['
  separator = ''
  for (const asset of assets) {
    yield (
      separator +
      JSON.stringify(asset, [
        'id',
        'workspaceId',
        'rev',
        'createdAt',
        'updatedAt',
        'mime',
        'bytes',
        'width',
        'height',
        'alt',
      ])
    )
    separator = ','
  }
  yield ']}'
}

function escape(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\`*_[\]()#!|~]/g, '\\$&')
    .replace(
      /^([ \t]*)([-+=]|\d+[.])/gm,
      (_, space, marker: string) => space + marker.slice(0, -1) + '\\' + marker.at(-1),
    )
    .replace(/\r\n?|\n/g, '  \n')
}

function link(label: string, url: string) {
  if (!isWebLink(url)) return label
  const href = new URL(url).href
    .replace(/[()\\]/g, (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase())
    .replaceAll('&', '&amp;')
  return `[${label}](${href})`
}

function code(text: string, block: boolean) {
  let length = block ? 3 : 1
  for (const run of text.matchAll(/`+/g)) length = Math.max(length, run[0].length + 1)
  const fence = '`'.repeat(length)
  const pad = block ? '\n' : /^`|`$|^ .* $/.test(text) ? ' ' : ''
  return fence + pad + text + pad + fence
}

const extensions: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
}
function safeId(id: string) {
  if (!uuid(id)) throw Error('Invalid export reference.')
  return id
}

function byCanvas<T extends { canvasId: string }>(records: Record<string, T>) {
  const index = new Map<string, T[]>()
  for (const id in records) {
    const row = records[id]
    const bucket = index.get(row.canvasId)
    if (bucket) bucket.push(row)
    else index.set(row.canvasId, [row])
  }
  return index
}

function* documents({ graph, rootCanvasId, assets }: Snapshot) {
  const images = new Map(assets.map((asset) => [asset.id, asset]))
  function path(id: string) {
    const mime = images.get(id)?.mime
    if (!mime || !Object.hasOwn(extensions, mime)) throw Error('Missing or unsupported attachment.')
    return `attachments/${safeId(id)}.${extensions[mime]}`
  }
  function image(id: string, alt: string) {
    return `![${escape(alt || images.get(id)?.alt || '')}](${path(id)})`
  }
  function page(id: string) {
    return id === rootCanvasId ? 'README.md' : `canvas-${safeId(id)}.md`
  }
  function rich({ type, attrs, content = [], text = '', marks = [] }: RichText): string {
    switch (type) {
      case 'text': {
        let value = escape(text)
        for (const mark of marks) {
          switch (mark.type) {
            case 'bold':
              value = `**${value}**`
              break
            case 'italic':
              value = `*${value}*`
              break
            case 'strike':
              value = `~~${value}~~`
              break
            case 'underline':
              value = `<u>${value}</u>`
              break
            case 'code':
              return code(text.replace(/[\r\n]+/g, ' '), false)
            case 'link':
              value = link(value, String(mark.attrs?.href))
              break
          }
        }
        return value
      }
      case 'image':
        return image(String(attrs?.src), String(attrs?.alt ?? ''))
      case 'hardBreak':
        return '  \n'
      case 'paragraph':
        return content.map(rich).join('')
      case 'heading':
        return '#'.repeat(Number(attrs?.level ?? 1)) + ' ' + content.map(rich).join('')
      case 'blockquote':
        return content.map(rich).join('\n\n').replace(/^/gm, '> ')
      case 'codeBlock':
        return code(content.map((child) => child.text).join(''), true)
      case 'orderedList':
      case 'bulletList':
      case 'taskList':
        return content
          .map((item, index) => {
            const prefix = type === 'orderedList' ? `${Number(attrs?.start ?? 1) + index}. ` : '- '
            const box = type === 'taskList' ? `[${item.attrs?.checked ? 'x' : ' '}] ` : ''
            return prefix + box + rich(item).replaceAll('\n', '\n' + ' '.repeat(prefix.length))
          })
          .join('\n')
      default:
        return content.map(rich).join('\n\n')
    }
  }
  function render(p: Payload) {
    switch (p.kind) {
      case 'note':
        return rich(p.doc)
      case 'text':
        return escape(p.value)
      case 'link':
        return link(escape(p.title || p.url), p.url)
      case 'image':
        return image(p.assetId, p.caption)
      case 'portal': {
        const name = p.title || graph.canvases[p.childCanvasId].name
        return `[${escape(name)}](${page(p.childCanvasId)})`
      }
    }
  }

  const nodes = byCanvas(graph.nodes)
  const edges = byCanvas(graph.edges)
  const numbers = new Map<string, number>()
  for (const cards of nodes.values()) cards.forEach((node, i) => numbers.set(node.id, i + 1))
  function* canvas(id: string) {
    const { name, parentPortalId } = graph.canvases[id]
    yield `# ${escape(name)}\n\n`
    if (parentPortalId) yield `[Parent canvas](${page(graph.nodes[parentPortalId].canvasId)})\n\n`
    else yield '[Unplaced](Unplaced.md)\n\n'
    for (const node of nodes.get(id) ?? []) {
      const number = numbers.get(node.id)
      const group = node.groupId && graph.groups[node.groupId]
      yield `## Card ${number}\n\n`
      if (group)
        yield `Group: ${escape(group.name)}${group.mainNodeId === node.id ? ' (main)' : ''}\n\n`
      yield render(node.payload) + '\n\n'
    }
    function endpoint(key: string) {
      const number = numbers.get(key)
      const target = graph.nodes[key].canvasId
      return `[Card ${number}](${target === id ? '' : page(target)}#card-${number})`
    }
    if (edges.has(id)) yield '## Connections\n\n'
    for (const edge of edges.get(id) ?? []) {
      const arrow = { forward: '→', none: '—', both: '↔' }[edge.direction]
      const label = edge.label ? ': ' + escape(edge.label) : ''
      yield `- ${endpoint(edge.sourceId)} ${arrow} ${endpoint(edge.targetId)}${label}\n`
    }
  }
  function* inbox() {
    yield '# Unplaced\n\n[Root canvas](README.md)\n\n'
    for (const id in graph.inbox) yield render(graph.inbox[id].payload) + '\n\n---\n\n'
  }
  for (const id in graph.canvases) yield [page(id), canvas(id)] as const
  yield ['Unplaced.md', inbox()] as const
  for (const asset of assets) yield [path(asset.id), asset.original] as const
}

export async function textExport(
  data: Snapshot,
  format: 'json' | 'markdown',
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted()
  const parts: BlobPart[] = []
  let deadline = performance.now() + 8
  async function pause() {
    const { promise, resolve } = Promise.withResolvers<void>()
    setTimeout(resolve, 0)
    await promise
    signal.throwIfAborted()
    deadline = performance.now() + 8
  }
  const encoder = new TextEncoder()
  async function write(records: Iterable<string>, file?: ZipPassThrough) {
    let buffer = ''
    function flush() {
      if (file) file.push(encoder.encode(buffer))
      else parts.push(buffer)
      buffer = ''
    }
    for (const record of records) {
      for (let start = 0; start < record.length;) {
        let end = Math.min(start + 65536, record.length)
        // Never encode the two halves of a Unicode character separately.
        if (end < record.length && /[\uD800-\uDBFF]/.test(record[end - 1])) end--
        buffer += record.slice(start, end)
        start = end
        if (buffer.length >= 65536) flush()
        if (performance.now() >= deadline) await pause()
      }
    }
    if (buffer) flush()
  }
  if (format === 'json') {
    await write(json(data))
    signal.throwIfAborted()
    return new Blob(parts, { type: 'application/json' })
  }
  // fflate writes classic ZIP, not ZIP64. Fail before offsets or entry counts wrap.
  let bytesWritten = 0,
    entries = 0
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    bytesWritten += chunk.byteLength
    if (bytesWritten >= 0xffffffff) throw Error('Markdown ZIP exceeds 4 GiB.')
    parts.push(chunk)
  })
  for (const [name, source] of documents(data)) {
    if (++entries >= 65535) throw Error('Too many files for Markdown ZIP.')
    const file = new ZipPassThrough(name)
    zip.add(file)
    if (source instanceof Blob) {
      const step = 256 * 1024
      for (let offset = 0; offset < source.size; offset += step) {
        const bytes = await source.slice(offset, offset + step).arrayBuffer()
        signal.throwIfAborted()
        file.push(new Uint8Array(bytes))
        if (performance.now() >= deadline) await pause()
      }
    } else await write(source, file)
    signal.throwIfAborted()
    file.push(new Uint8Array(), true)
  }
  zip.end()
  return new Blob(parts, { type: 'application/zip' })
}
