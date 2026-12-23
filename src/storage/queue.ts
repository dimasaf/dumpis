import type { Command } from '../domain/commands'
import { Conflict, repository } from './repository'
export type Status = 'Saving…' | 'Saved locally' | 'Save failed' | 'Conflict'
type Job = { key?: string; write: () => Promise<void>; command?: Command }
export class Queue {
  jobs: Job[] = []
  private running?: Promise<void>
  error: unknown
  timer?: ReturnType<typeof setTimeout>
  notify: (status: Status) => void = () => {}
  publish: () => void = () => {}
  enqueue(job: Job, delay = 0) {
    const last = this.jobs.at(-1)
    if (job.key && last?.key === job.key && (!this.running || this.jobs.length > 1)) this.jobs.pop()
    this.jobs.push(job)
    if (this.error) return
    this.notify('Saving…')
    if (!delay) void this.flush()
    else this.timer ??= setTimeout(() => void this.flush(), delay)
  }
  save(command: Command, key?: string) {
    this.enqueue({ command, key, write: () => repository.commit(command) }, key ? 180 : 0)
  }
  retry() {
    this.error = undefined
    void this.flush()
  }
  flush(): Promise<void> {
    clearTimeout(this.timer)
    this.timer = undefined
    if (this.error || !this.jobs.length) return Promise.resolve()
    return (this.running ??= Promise.resolve().then(() => this.drain()))
  }
  private async drain() {
    try {
      while (this.jobs.length) {
        const job = this.jobs[0]
        await job.write()
        this.jobs.shift()
        if (job.command) this.publish()
      }
      this.notify('Saved locally')
    } catch (e) {
      this.error = e
      this.notify(e instanceof Conflict ? 'Conflict' : 'Save failed')
    } finally {
      this.running = undefined
    }
  }
}
export const queue = new Queue()
