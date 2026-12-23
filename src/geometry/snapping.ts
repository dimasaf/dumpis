import type { Point } from '../domain/model'
import type { Spatial } from './index'

type Guide = { x1: number; y1: number; x2: number; y2: number }
type Positions = Map<string, Point>
export type SnapResult = { positions: Positions; guides: Guide[] }
export type Snap = (positions: Positions, zoom: number) => SnapResult

export function createSnap(spatial: Spatial, eligible: (id: string) => boolean): Snap {
  return (positions, zoom) => {
    const guides: Guide[] = []
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity,
      moved = false
    for (const [id, p] of positions) {
      const e = spatial.entries.get(id)
      if (!e) return { positions, guides }
      moved ||= p.x !== e.minX || p.y !== e.minY
      left = Math.min(left, p.x)
      top = Math.min(top, p.y)
      right = Math.max(right, p.x + (e.maxX - e.minX))
      bottom = Math.max(bottom, p.y + (e.maxY - e.minY))
    }
    if (!moved) return { positions, guides }

    const tolerance = 6 / zoom
    // Bound the guide span even at overview zoom; the tolerance applies to the exact anchors.
    const reach = Math.min(960, 640 / zoom)
    const nearby = spatial.tree
      .search({
        minX: left - reach,
        minY: top - reach,
        maxX: right + reach,
        maxY: bottom + reach,
      })
      .filter((e) => !positions.has(e.id) && eligible(e.id))
    type Entry = (typeof nearby)[number]

    function axis(horizontal: boolean, start: number, end: number, low: number, high: number) {
      const min = horizontal ? 'minX' : 'minY'
      const max = horizontal ? 'maxX' : 'maxY'
      const crossMin = horizontal ? 'minY' : 'minX'
      const crossMax = horizontal ? 'maxY' : 'maxX'
      let best = Infinity,
        anchor = 0,
        rank = Infinity,
        span = Infinity,
        target: Entry | undefined,
        before: Entry | undefined,
        after: Entry | undefined
      function align(e: Entry, from: number, to: number, priority: number) {
        const distance = Math.abs(to - from)
        if (distance > tolerance || priority > rank) return
        const gap = Math.max(low - e[crossMax], e[crossMin] - high, 0)
        if (
          priority === rank &&
          (distance > Math.abs(best) || (distance === Math.abs(best) && gap >= span))
        )
          return
        rank = priority
        best = to - from
        anchor = to
        span = gap
        target = e
      }
      for (const e of nearby) {
        align(e, start, e[min], 0)
        align(e, end, e[max], 0)
        align(e, start, e[max], 0)
        align(e, end, e[min], 0)
        align(e, (start + end) / 2, (e[min] + e[max]) / 2, 1)
        if (e[crossMax] <= low || e[crossMin] >= high) continue
        if (e[max] <= start && (!before || e[max] > before[max])) before = e
        if (e[min] >= end && (!after || e[min] < after[min])) after = e
      }
      function line(x1: number, y1: number, x2: number, y2: number) {
        return horizontal ? { x1, y1, x2, y2 } : { x1: y1, y1: x1, x2: y2, y2: x2 }
      }
      if (target) {
        guides.push(
          line(
            anchor,
            Math.min(low, target[crossMin]) - tolerance,
            anchor,
            Math.max(high, target[crossMax]) + tolerance,
          ),
        )
        return best
      }

      // Match the two gaps around the block, or extend an existing row/column.
      let gaps: [Guide, Guide] | undefined
      function spacing(
        a: Entry,
        b: Entry,
        delta: number,
        first: number,
        second: number,
        gap: number,
      ) {
        if (Math.abs(delta) > tolerance || Math.abs(delta) >= Math.abs(best)) return
        const from = Math.max(low, a[crossMin], b[crossMin])
        const to = Math.min(high, a[crossMax], b[crossMax])
        if (to <= from) return
        const mid = (from + to) / 2
        gaps = [line(first, mid, first + gap, mid), line(second, mid, second + gap, mid)]
        best = delta
      }
      if (before && after) {
        const gap = (after[min] - before[max] - (end - start)) / 2
        spacing(before, after, before[max] + gap - start, before[max], after[min] - gap, gap)
      }
      for (const e of nearby) {
        if (before && e[max] < before[min]) {
          const gap = before[min] - e[max]
          spacing(e, before, before[max] + gap - start, e[max], before[max], gap)
        }
        if (after && e[min] > after[max]) {
          const gap = e[min] - after[max]
          spacing(after, e, after[min] - gap - end, after[min] - gap, after[max], gap)
        }
      }
      if (!gaps) return 0
      guides.push(...gaps)
      return best
    }
    const dx = axis(true, left, right, top, bottom)
    const dy = axis(false, top, bottom, left, right)
    if (!dx && !dy) return { positions, guides }
    const snapped: Positions = new Map()
    for (const [id, p] of positions) snapped.set(id, { x: p.x + dx, y: p.y + dy })
    return { positions: snapped, guides }
  }
}
