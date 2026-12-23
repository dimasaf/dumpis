export function queries({ notes, edges, images }) {
  const name = (i) => notes.at(i).text.split(' A longer note', 1)[0]
  // The seed labels every tenth edge, starting at Connection 1. Even images are inline.
  const lastLabel = Math.floor((edges.length - 1) / 10) * 10 + 1
  const cases = [
    ['note', 'Listen again'],
    ['caption', images.at(-1).caption],
    ['label', `Connection ${lastLabel}`],
    ['group', 'Group 2'],
    ['miss', 'purple metronome'],
    ['late-note', name(-1)],
    ['note', 'Sketch the controls'],
    ['caption', images.at(-3).caption],
    ['group', 'Group 5'],
    ['label', `Connection ${lastLabel - 10}`],
    ['note', 'Ideas for tomorrow'],
    ['late-note', name(-2)],
    ['miss', 'unpublished prototype'],
    ['note', 'WARMER GLOW'],
    ['inline', images.at(-2).caption, name(images.length - 2)],
    ['note', 'longer note'],
    ['label', `Connection ${lastLabel - 20}`],
    ['group', 'Group 3'],
    ['caption', images.at(-5).caption],
    ['late-note', name(-3)],
  ]
  if (cases.length !== 20 || new Set(cases.map(([, q]) => q)).size !== 20)
    throw Error('Expected 20 distinct searches')
  return cases
}

// Both clocks run in Chromium. Playwright only submits the input and retrieves the sample.
export function instrument(input) {
  input.addEventListener(
    'input',
    () => {
      const start = performance.now()
      const query = input.value
      window.measurement = new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          const results = document.querySelector('.results')
          if (results?.dataset.query !== query) return
          const dom = performance.now() - start
          observer.disconnect()
          requestAnimationFrame(() => requestAnimationFrame(finish))
          function finish() {
            const ms = performance.now() - start
            clearTimeout(timer)
            const buttons = results.querySelectorAll('button.nav')
            const first = buttons[0] ?? results.querySelector('button')
            const box = first?.getBoundingClientRect()
            const visible =
              first?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
              first.contains(
                document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
              )
            resolve({
              query,
              start,
              dom,
              ms,
              current: input.value === query && results.dataset.query === query,
              count: buttons.length,
              first: visible ? first.innerText : null,
              empty: !buttons.length && results.innerText.includes('No thoughts found.'),
              heap: performance.memory?.usedJSHeapSize ?? null,
            })
          }
        })
        observer.observe(document, {
          subtree: true,
          childList: true,
          attributeFilter: ['data-query'],
        })
        const timer = setTimeout(() => {
          observer.disconnect()
          resolve({ query, start, error: 'Timed out waiting for painted results' })
        }, 5000)
      })
    },
    true,
  )
}

export async function search(input, [kind, query, owner]) {
  await input.fill(query)
  const sample = await input.page().evaluate(() => window.measurement)
  if (sample?.query !== query) throw Error(`Missing input event for ${query}`)
  const text = sample.first?.toLowerCase()
  const matches = (value) => text?.includes(value.toLowerCase())
  const correct =
    kind === 'miss'
      ? sample.empty && text === 'clear search'
      : sample.count && (matches(query) || (owner && matches(owner)))
  if (
    !sample.error &&
    (!correct || !sample.current || !Number.isFinite(sample.ms) || sample.ms <= 0)
  )
    sample.error = `Incorrect or invisible results for ${query}: ${sample.first}`
  return { kind, ...sample }
}
