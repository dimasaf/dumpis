import type { Camera } from '../domain/model'

export class CameraTrail {
  private past: Camera[] = []
  private future: Camera[] = []
  private lastMotion = -Infinity
  record(from: Camera, to: Camera, motionAt?: number) {
    if (from.tx === to.tx && from.ty === to.ty && from.zoom === to.zoom) return
    // Wheel and pointer previews describe one gesture, not individual destinations.
    if (motionAt === undefined || motionAt - this.lastMotion > 200) {
      this.past.push(from)
      if (this.past.length > 100) this.past.shift()
      this.future.length = 0
    }
    this.lastMotion = motionAt ?? -Infinity
  }
  step(current: Camera, forward: boolean) {
    const target = (forward ? this.future : this.past).pop()
    if (!target) return
    this.lastMotion = -Infinity
    ;(forward ? this.past : this.future).push(current)
    return target
  }
}
