import { title, type Item, type RichText } from './model'

export type SearchHit = { id: string; table: 'nodes' | 'groups' | 'edges' | 'inbox'; name: string }
export type SearchChange = { id: string; hit?: SearchHit }

export function documentFor(item: Item): SearchChange {
  const { id, table } = item
  if (table === 'canvases') return { id }
  let name: string
  if (item.table === 'groups') name = item.name
  else if (item.table === 'edges') name = item.label ?? ''
  else {
    const p = item.payload
    name = title(p)
    if (p.kind === 'link' && p.title) name += '\n' + p.url
    if (p.kind === 'note') {
      function links(node: RichText) {
        for (const mark of node.marks ?? [])
          if (mark.type === 'link' && mark.attrs?.href) name += '\n' + mark.attrs.href
        node.content?.forEach(links)
      }
      links(p.doc)
    }
  }
  return name ? { id, hit: { table, id, name } } : { id }
}

function grams(text: string) {
  const tokens = new Set<string>()
  for (let i = 0; i <= text.length - 3; i++) tokens.add(text.slice(i, i + 3))
  return tokens
}

export class SearchIndex {
  private docs = new Map<string, { hit: SearchHit; text: string }>()
  private postings = new Map<string, Set<string>>()
  update({ id, hit }: SearchChange) {
    const old = this.docs.get(id)
    if (old && old.hit.name === hit?.name && old.hit.table === hit.table) return
    if (old) {
      for (const token of grams(old.text)) {
        const ids = this.postings.get(token)!
        ids.delete(id)
        if (!ids.size) this.postings.delete(token)
      }
      this.docs.delete(id)
    }
    if (!hit) return
    const text = hit.name.toLowerCase()
    this.docs.set(id, { hit, text })
    for (const token of grams(text)) {
      let ids = this.postings.get(token)
      if (!ids) this.postings.set(token, (ids = new Set()))
      ids.add(id)
    }
  }
  find(query: string) {
    const q = query.trim().toLowerCase()
    const hits: SearchHit[] = []
    if (!q) return hits
    // The rarest trigram bounds the scan; verify contiguous matches including punctuation.
    let candidates: Set<string> | undefined
    for (const token of grams(q)) {
      const ids = this.postings.get(token)
      if (!ids) return []
      if (!candidates || ids.size < candidates.size) candidates = ids
    }
    for (const id of candidates ?? this.docs.keys()) {
      const { text, hit } = this.docs.get(id)!
      const i = text.indexOf(q)
      if (i < 0) continue
      const start = Math.max(0, i - 28)
      hits.push({
        ...hit,
        name: (start ? '…' : '') + hit.name.slice(start, i + q.length + 80).replace(/\s+/g, ' '),
      })
      if (hits.length === 80) break
    }
    return hits
  }
}

export type IndexMessage = { changes: SearchChange[] } | { query: string; job: number }
export type SearchResult = { hits: SearchHit[]; job: number }
