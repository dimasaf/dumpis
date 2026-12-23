import { expect, it } from 'vitest'
import { base, emptyGraph, note, type Inbox } from '../domain/model'
import { apply, remove, replace } from '../domain/commands'
import { SearchIndex, documentFor } from '../domain/search'
import { resetSearch, search, updateSearch } from '../state/search'
const row: Inbox = {
  ...base('w', 'a'),
  table: 'inbox',
  payload: {
    kind: 'note',
    doc: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Hello',
              marks: [{ type: 'link', attrs: { href: 'https://sound.example' } }],
            },
            { type: 'text', text: ' radio' },
          ],
        },
        { type: 'image', attrs: { src: 'hidden-id', alt: 'Brass dial' } },
      ],
    },
  },
}
it('finds contiguous text across marks, image captions and link destinations without indexing internal IDs', () => {
  const index = new SearchIndex()
  index.update(documentFor(row))
  for (const text of ['LO radio', 'DI', 'sound.example', 'Brass dial'])
    expect(index.find(text)[0]?.id).toBe('a')
  expect(index.find('hidden-id')).toEqual([])
  expect(index.find('Hello dial')).toEqual([])
  index.update(documentFor({ ...row, payload: note('updated') }))
  expect(index.find('radio')).toEqual([])
  expect(index.find('pdat')).toHaveLength(1)
  index.update({ id: row.id })
  expect(index.find('pdat')).toEqual([])
})
it('aborts superseded queries, and a change while building cannot republish deleted or stale hits', async () => {
  const graph = emptyGraph()
  graph.inbox.a = row
  resetSearch(graph)
  const controller = new AbortController()
  const stale = search('radio', controller.signal)
  const next = search('dial', controller.signal)
  const cmd = [replace(row, { ...row, payload: note('new text') })]
  const changed = apply(graph, cmd)
  updateSearch(cmd, changed)
  await expect(stale).rejects.toMatchObject({ name: 'AbortError' })
  await expect(next).resolves.toEqual([])
  await expect(search('new', controller.signal)).resolves.toMatchObject([{ id: 'a' }])
  const deleted = [remove(changed.inbox.a)]
  updateSearch(deleted, apply(changed, deleted))
  await expect(search('new', controller.signal)).resolves.toEqual([])
  const pending = search('new', controller.signal)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
})
