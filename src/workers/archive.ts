import { packArchive, unpackArchive } from '../storage/archive'
import type { Snapshot } from '../storage/backup'

self.onmessage = async ({ data }: { data: Blob | Snapshot }) => {
  try {
    postMessage({ result: await (data instanceof Blob ? unpackArchive(data) : packArchive(data)) })
  } catch (error) {
    postMessage({ error: error instanceof Error ? error.message : 'Unable to read the backup.' })
  }
}
