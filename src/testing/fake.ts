import type { Intent, Renderer, Scene } from '../renderers/contract'
export class FakeRenderer implements Renderer {
  scene?: Scene
  emit?: (i: Intent) => void
  mount(_host: HTMLElement, emit: (i: Intent) => void) {
    this.emit = emit
  }
  present(s: Scene) {
    this.scene = s
  }
  dispose() {
    this.scene = undefined
    this.emit = undefined
  }
}
