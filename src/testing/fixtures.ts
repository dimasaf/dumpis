export const counts = {
  Small: [100, 150, 20],
  Medium: [500, 700, 50],
  Large: [2000, 3000, 300],
  Extreme: [10000, 15000, 1000],
} as const
export type Size = keyof typeof counts
export function fixture(size: Size, dense = false) {
  let seed = 42
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const [n, e, a] = counts[size]
  const uuid = (i: number) => '00000000-0042-4000-8000-' + String(i + 1).padStart(12, '0')
  const columns = dense ? 25 : 5
  const notes = Array.from({ length: n }, (_, i) => {
    const x = (i % columns) * (dense ? 50 : 286) + 12
    const y = Math.floor(i / columns) * (dense ? 90 : 178) + 12
    const label = [
      'Listen again',
      'Sketch the controls',
      'Ideas for tomorrow',
      'Test a warmer glow',
    ][Math.floor(random() * 4)]
    return {
      id: uuid(i),
      x,
      y,
      group: i % 5,
      check: i % 8 === 3,
      text:
        label +
        ' ' +
        i +
        (i % 13 === 5 ? ' A longer note about the texture of an old radio.'.repeat(5) : ''),
    }
  })
  const edges = Array.from({ length: e }, (_, i) => {
    const source = i < 20 ? 0 : Math.floor(random() * n)
    const target = (source + 1 + Math.floor(random() * (n - 1))) % n
    return { id: uuid(i + n), source: uuid(source), target: uuid(target) }
  })
  const images = Array.from({ length: a }, (_, i) => ({
    id: uuid(i + n + e),
    embedded: i % 2 === 0,
    owner: uuid(i),
    caption: 'Reference ' + i,
    width: [4000, 1024, 512, 256][i % 4],
    height: [3000, 768, 384, 192][i % 4],
  }))
  return { notes, edges, images, seed: 42, version: 2 }
}
