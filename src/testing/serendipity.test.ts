import { expect, it } from 'vitest'
import { base, emptyGraph, note, type Card, type Line } from '../domain/model'
import { discover } from '../domain/serendipity'

function card(id: string, text: string, props: Partial<Card> = {}): Card {
  return {
    ...base('w', id),
    updatedAt: '2026-01-01T00:00:00Z',
    table: 'nodes',
    canvasId: 'root',
    payload: note(text),
    x: 0,
    y: 0,
    width: 200,
    ...props,
  }
}

function edge(sourceId: string, targetId: string): Line {
  return {
    ...base('w', sourceId + targetId),
    table: 'edges',
    canvasId: 'root',
    sourceId,
    targetId,
    sourceSide: 'right',
    targetSide: 'left',
    direction: 'forward',
  }
}

it('matches normalized caption words, crosses canvases and rotates only eligible cards', () => {
  const graph = emptyGraph()
  const source = card('source', 'The CAFe\u0301 and radio')
  graph.nodes = {
    source,
    echo: card('echo', '', {
      payload: { kind: 'image', caption: 'Café', assetId: 'photo', ratio: 1 },
    }),
    bridge: card('bridge', 'Radio dial', { canvasId: 'child' }),
    portal: card('portal', '', {
      payload: { kind: 'portal', childCanvasId: 'child', title: 'Radio' },
    }),
    far: card('far', 'The coast', { x: 5000 }),
    near: card('near', 'The mountains'),
  }
  graph.inbox.draft = { ...base('w', 'draft'), table: 'inbox', payload: note('Café radio') }
  const shuffle = discover(graph, source)
  expect(shuffle(0)).toMatchObject([
    { kind: 'Echo', card: { id: 'echo' }, reason: expect.stringContaining('café') },
    { kind: 'Bridge', card: { id: 'bridge' }, reason: expect.stringContaining('radio') },
    { kind: 'Wildcard', card: { id: 'far' } },
  ])
  expect(shuffle(1)[2].card.id).toBe('near')
  expect(shuffle(-1)).toEqual(shuffle(1))
  expect(shuffle(0)[2].card.id).toBe('far')
})

it('follows shared neighbors in either direction and uses direct links only as a last resort', () => {
  const graph = emptyGraph()
  const source = card('source', 'Copper')
  graph.nodes = { source, hub: card('hub', 'Copper'), peer: card('peer', 'Ocean') }
  graph.edges = { incoming: edge('hub', 'source'), outgoing: edge('hub', 'peer') }
  expect(discover(graph, source)(0)).toMatchObject([
    { kind: 'Echo', card: { id: 'peer' }, reason: expect.stringContaining('connect') },
  ])
  delete graph.nodes.peer
  delete graph.edges.outgoing
  expect(discover(graph, source)(0)).toMatchObject([{ card: { id: 'hub' } }])
})

it('resurfaces an older ungrouped card without implying a text match', () => {
  const graph = emptyGraph()
  const source = card('source', 'The shore')
  graph.nodes.source = source
  expect(discover(graph, source)(0)).toEqual([])
  graph.nodes.old = card('old', 'The cabin', { updatedAt: '2024-11-20T00:00:00Z' })
  expect(discover(graph, source)(0)).toMatchObject([
    { kind: 'Echo', card: { id: 'old' }, reason: expect.stringContaining('2024-11-20') },
  ])
})

it('reserves the only cross-project match for Bridge instead of using it as Echo', () => {
  const graph = emptyGraph()
  const source = card('source', 'Radio dial')
  graph.groups.art = {
    ...base('w', 'art'),
    table: 'groups',
    canvasId: 'root',
    name: 'Art',
    palette: 0,
    order: 0,
    mainNodeId: null,
  }
  graph.nodes = {
    source,
    old: card('old', 'Fog', { updatedAt: '2025-02-03T00:00:00Z' }),
    unrelated: card('unrelated', 'Sea', { groupId: 'art' }),
    match: card('match', 'Radio illustration', { groupId: 'art' }),
  }
  expect(discover(graph, source)(0)).toMatchObject([
    { kind: 'Echo', card: { id: 'old' } },
    { kind: 'Bridge', card: { id: 'match' }, reason: expect.stringContaining('Art') },
    { kind: 'Wildcard', card: { id: 'unrelated' } },
  ])
  delete graph.nodes.old
  expect(discover(graph, source)(0)[0]).toMatchObject({ kind: 'Bridge', card: { id: 'match' } })
})

it('ranks two distinct shared terms above one repeated term even when it is older', () => {
  const graph = emptyGraph()
  const source = card('source', 'Warm brass radio')
  graph.nodes = {
    source,
    repeated: card('repeated', 'Warm warm warm', { updatedAt: '2023-01-01T00:00:00Z' }),
    specific: card('specific', 'Brass radio knobs'),
  }
  const shuffle = discover(graph, source)
  expect(shuffle(0)[0]).toMatchObject({ kind: 'Echo', card: { id: 'specific' } })
  expect(shuffle(1)[0].card.id).toBe('repeated')
})

it('varies the initial wildcard among distant cards, then cycles through nearby ones too', () => {
  const graph = emptyGraph()
  const source = card('source', 'Plum')
  graph.nodes = {
    source,
    near: card('near', 'Garden'),
    far: card('far', 'Tides', { x: 4000 }),
    farther: card('farther', 'Piano', { y: 8000 }),
  }
  expect(discover(graph, source, undefined, 0)(0)[0].card.id).toBe('farther')
  const shuffle = discover(graph, source, undefined, 0.99)
  expect([-1, 0, 1, 2].map((seed) => shuffle(seed)[0].card.id)).toEqual([
    'farther',
    'far',
    'near',
    'farther',
  ])
})

it('only describes similar colors when both image previews have close RGB samples', () => {
  const graph = emptyGraph()
  function image(assetId: string) {
    return card(assetId, '', { payload: { kind: 'image', assetId, caption: '', ratio: 1 } })
  }
  const source = image('black')
  graph.nodes = { source, blue: image('blue'), charcoal: image('charcoal') }
  const tones = new Map([
    ['black', 0],
    ['blue', 0x0000ff],
    ['charcoal', 0x101010],
  ])
  expect(discover(graph, source, tones)(0)).toMatchObject([
    { kind: 'Echo', card: { id: 'charcoal' }, reason: expect.stringContaining('color') },
    { kind: 'Wildcard', card: { id: 'blue' } },
  ])
  tones.delete('charcoal')
  expect(discover(graph, source, tones)(0)).toMatchObject([{ kind: 'Wildcard' }])
})
