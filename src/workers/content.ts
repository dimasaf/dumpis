import { render, type ExportJob, type ExportReply } from '../export/content'

self.onmessage = async ({ data }: MessageEvent<ExportJob>) => {
  const { job, workspaceId, revision } = data
  const stamp = { job, workspaceId, revision }
  let reply: ExportReply
  try {
    reply = { ...stamp, file: await render(data, new AbortController().signal) }
  } catch (e) {
    reply = { ...stamp, error: e instanceof Error ? e.message : 'Could not create the export.' }
  }
  postMessage(reply)
}
