import type { Graph, Item } from './model'
export type Change = { before?: Item; after?: Item }
export type Command = Change[]
export const add = (after: Item): Change => ({ after })
export const remove = (before: Item): Change => ({ before })
export const replace = (before: Item, after: Item): Change => ({ before, after })
export const invert = (cmd: Command): Command =>
  cmd.map(({ after, before }) => ({ before: after, after: before })).reverse()
export function apply(current: Graph, cmd: Command): Graph {
  const graph = { ...current }
  for (const { before, after } of cmd) {
    const { table, id } = (after ?? before)!
    if (current[table] === graph[table]) Object.assign(graph, { [table]: { ...current[table] } })
    const rows: Record<string, Item> = graph[table]
    if (after) rows[id] = after
    else delete rows[id]
  }
  return graph
}
export function deletion(g: Graph, ids: Set<string>): Command {
  const changes: Command = []
  for (const id of ids) if (g.nodes[id]) changes.push(remove(g.nodes[id]))
  for (const e of Object.values(g.edges))
    if (ids.has(e.id) || ids.has(e.sourceId) || ids.has(e.targetId)) changes.push(remove(e))
  for (const group of Object.values(g.groups))
    if (group.mainNodeId && ids.has(group.mainNodeId))
      changes.push(replace(group, { ...group, mainNodeId: null }))
  return changes
}
