import { SearchIndex, type IndexMessage } from '../domain/search'

const index = new SearchIndex()
self.onmessage = ({ data }: MessageEvent<IndexMessage>) => {
  if ('changes' in data) for (const change of data.changes) index.update(change)
  else postMessage({ job: data.job, hits: index.find(data.query) })
}
