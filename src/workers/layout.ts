import ELK from 'elkjs/lib/elk.bundled.js'
import { layout, type LayoutInput, type LayoutResult } from '../geometry/layout'

self.onmessage = async ({ data }: MessageEvent<LayoutInput>) => {
  const { job, workspaceId, canvasId, revision } = data
  const result: LayoutResult = { job, workspaceId, canvasId, revision }
  try {
    result.positions = await layout(data, new ELK())
  } catch {
    // A failed computation returns its stamp without any partial positions.
  }
  postMessage(result)
}
