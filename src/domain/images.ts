import { add, remove, replace, type Command } from './commands'
import type { Card, Graph, Payload, RichText } from './model'

export type Photo = Extract<Payload, { kind: 'image' }>

export function pictures(doc: RichText): RichText[] {
  const images: RichText[] = []
  function visit(node: RichText) {
    if (node.type === 'image') images.push(node)
    else node.content?.forEach(visit)
  }
  visit(doc)
  return images
}

export function assetIds(payload: Payload): string[] {
  if (payload.kind === 'image') return [payload.assetId]
  if (payload.kind !== 'note') return []
  return pictures(payload.doc).map((node) => String(node.attrs?.src))
}

export function embed(graph: Graph, source: Card, target?: Card): Command {
  const image = source.payload
  if (image.kind !== 'image' || (target && target.payload.kind !== 'note')) return []
  const card = target ?? source
  const content = target?.payload.kind === 'note' ? (target.payload.doc.content ?? []) : []
  const attrs = { src: image.assetId, alt: image.caption, ratio: image.ratio, width: source.width }
  const doc = {
    type: 'doc',
    content: [...content, { type: 'image', attrs }, { type: 'paragraph' }],
  }
  const cmd = [replace(card, { ...card, payload: { kind: 'note', doc } })]
  if (!target) return cmd
  cmd.push(remove(source))
  for (const edge of Object.values(graph.edges)) {
    if (edge.sourceId !== source.id && edge.targetId !== source.id) continue
    const sourceId = edge.sourceId === source.id ? target.id : edge.sourceId
    const targetId = edge.targetId === source.id ? target.id : edge.targetId
    cmd.push(sourceId === targetId ? remove(edge) : replace(edge, { ...edge, sourceId, targetId }))
  }
  const group = graph.groups[source.groupId ?? '']
  if (group?.mainNodeId === source.id)
    cmd.push(
      replace(group, { ...group, mainNodeId: target.groupId === group.id ? target.id : null }),
    )
  return cmd
}

// Match a single occurrence, not every reference to the same immutable asset.
export function changePicture(
  card: Card,
  image: RichText,
  attrs: Record<string, unknown>,
  detached?: Card,
): Command {
  if (card.payload.kind !== 'note') return []
  function rewrite(node: RichText): RichText {
    if (node === image) return { ...node, attrs }
    if (!node.content) return node
    const content = node.content.filter((child) => !detached || child !== image).map(rewrite)
    if (!content.length && (node.type === 'doc' || node.type === 'blockquote'))
      content.push({ type: 'paragraph' })
    return { ...node, content }
  }
  const doc = rewrite(card.payload.doc)
  const cmd = [replace(card, { ...card, payload: { kind: 'note', doc } })]
  if (detached) cmd.push(add(detached))
  return cmd
}
