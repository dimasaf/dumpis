import type { Detail } from './contract'

const levels: Detail[] = ['groups', 'block', 'title', 'summary', 'full']
const thresholds = [0.1, 0.3, 0.6, 1]
export function detailAt(zoom: number, prior?: Detail): Detail {
  const band = thresholds.findIndex((limit) => zoom < limit)
  if (band === -1) return 'full'
  // Keep aggregate mode synchronized with the group overlay at 10%.
  if (band > 0 && prior === levels[band + 1] && zoom >= thresholds[band] * 0.97) return prior
  return levels[band]
}
