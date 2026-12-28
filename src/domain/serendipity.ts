import { title, type Card, type Graph } from './model'

export type Discovery = {
  kind: 'Echo' | 'Bridge' | 'Wildcard'
  card: Card
  reason: string
}

const common = new Set(
  'an and are as at be but by can do for from had has have how if in is it its my of on or our so that the their then there these this to was we were what when which will with you your http https www com'.split(
    ' ',
  ),
)

function words(card: Card) {
  const text = title(card.payload).normalize('NFC').toLowerCase()
  return text.match(/\p{L}[\p{L}\p{M}\p{N}]+/gu) ?? []
}

function similarTone(a: number, b: number) {
  const red = (a >> 16) - (b >> 16)
  const green = ((a >> 8) & 255) - ((b >> 8) & 255)
  const blue = (a & 255) - (b & 255)
  return red * red + green * green + blue * blue <= 40 * 40
}

type Candidate = {
  card: Card
  overlap: string
  strength: number
  across: boolean
  distance: number
}

function oldest(a: Candidate, b: Candidate) {
  const left = a.card.updatedAt
  const right = b.card.updatedAt
  return left < right ? -1 : left > right ? 1 : 0
}

/** Prepare once per source. Rotating only walks past already picked cards. */
export function discover(
  graph: Graph,
  source: Card,
  tones?: ReadonlyMap<string, number>,
  chance = 0,
) {
  const terms = new Set(words(source).filter((word) => !common.has(word)))
  const tone = source.payload.kind === 'image' ? tones?.get(source.payload.assetId) : undefined
  const direct = new Set<string>()
  const mutual = new Set<string>()
  const edges = Object.values(graph.edges)
  for (const { sourceId, targetId } of edges) {
    if (sourceId === source.id) direct.add(targetId)
    if (targetId === source.id) direct.add(sourceId)
  }
  if (direct.size) {
    for (const { sourceId, targetId } of edges) {
      if (direct.has(sourceId)) mutual.add(targetId)
      if (direct.has(targetId)) mutual.add(sourceId)
    }
  }

  const cards = Object.values(graph.nodes).filter(
    (card) => card.id !== source.id && card.payload.kind !== 'portal',
  )
  const skipDirect = cards.some((card) => !direct.has(card.id))
  const candidates: Candidate[] = []
  const matches = new Set<string>()
  let latest = source.updatedAt
  for (const card of cards) {
    if (skipDirect && direct.has(card.id)) continue
    if (card.updatedAt > latest) latest = card.updatedAt
    const otherCanvas = card.canvasId !== source.canvasId
    const across = otherCanvas || card.groupId !== source.groupId
    // Coordinates have no shared frame of reference across canvases.
    const distance = otherCanvas ? Infinity : Math.hypot(card.x - source.x, card.y - source.y)
    let overlap = ''
    if (mutual.has(card.id)) overlap = 'Both connect to the same card'
    else if (tone !== undefined && card.payload.kind === 'image') {
      const other = tones?.get(card.payload.assetId)
      if (other !== undefined && similarTone(tone, other)) overlap = 'Similar average image color'
    }
    let strength = overlap ? 1 : 0
    if (terms.size) {
      let shared = ''
      for (const word of words(card)) {
        if (!terms.has(word)) continue
        matches.add(word)
        if (word.length > shared.length) shared = word
      }
      if (shared) {
        strength += matches.size
        matches.clear()
        if (!overlap) overlap = `Both mention “${shared}”`
      }
    }
    candidates.push({ card, overlap, across, distance, strength })
  }

  const strongest = (a: Candidate, b: Candidate) => b.strength - a.strength || oldest(a, b)
  const bridges = candidates.filter((c) => c.across).sort(strongest)
  const echoes = candidates.filter((c) => !c.across && c.overlap).sort(strongest)
  if (!echoes.length) {
    for (const c of candidates) {
      if (!c.across && c.card.updatedAt < latest) echoes.push(c)
    }
    echoes.sort(oldest)
  }
  // Reserve the strongest cross-project match for Bridge, even without local echoes.
  if (!echoes.length) {
    for (let i = 1; i < bridges.length && bridges[i].strength; i++) echoes.push(bridges[i])
  }
  // Remove fixed picks now so a one-step rotation never lands on a blocked slot.
  const fixedEcho = echoes.length === 1 ? echoes[0] : undefined
  if (fixedEcho?.across) bridges.splice(bridges.indexOf(fixedEcho), 1)
  const fixedBridge = bridges.length === 1 ? bridges[0] : undefined
  const wildcards =
    fixedEcho || fixedBridge
      ? candidates.filter((c) => c !== fixedEcho && c !== fixedBridge)
      : candidates
  wildcards.sort((a, b) => a.strength - b.strength || b.distance - a.distance)
  let band = 0
  for (const c of wildcards) {
    if (
      c.strength !== wildcards[0].strength ||
      (wildcards[0].distance > 1000 && c.distance <= 1000)
    )
      break
    band++
  }
  const start = Math.floor(chance * band)

  return (seed: number): Discovery[] => {
    const results: Discovery[] = []
    function pick(pool: Candidate[], offset = 0) {
      for (let i = 0; i < pool.length; i++) {
        const c = pool[(((seed + offset + i) % pool.length) + pool.length) % pool.length]
        if (!results.some((result) => result.card === c.card)) return c
      }
    }
    const echo = pick(echoes)
    if (echo) {
      const reason = echo.overlap || `Last edited ${echo.card.updatedAt.slice(0, 10)}`
      results.push({ kind: 'Echo', card: echo.card, reason })
    }
    const bridge = pick(bridges)
    if (bridge) {
      const { card, overlap } = bridge
      let place = 'Ungrouped notes'
      if (card.canvasId !== source.canvasId) place = 'Another canvas'
      else if (card.groupId) place = `From ${graph.groups[card.groupId].name}`
      results.push({ kind: 'Bridge', card, reason: overlap ? `${place} · ${overlap}` : place })
    }
    const wild = pick(wildcards, start)
    if (wild) {
      let reason = 'A chance pick'
      if (wild.card.canvasId !== source.canvasId) reason = 'From another canvas'
      else if (wild.distance > 1000) reason = 'Far away on this canvas'
      results.push({ kind: 'Wildcard', card: wild.card, reason })
    }
    return results
  }
}
