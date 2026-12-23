import { useEffect, useRef, useMemo, useState } from 'react'
import { IconContext } from '@phosphor-icons/react'
import { MotionConfig } from 'motion/react'
import { presentBoard } from '../renderers/presenter'
import { FlowRenderer } from '../renderers/react-flow'
import { toggleControls, useBoard } from '../state/workspace'
import { Controls, SaveState } from '../components/Controls'
import { Labels, Sidebar } from '../components/Sidebar'
import { Minimap } from '../components/Minimap'
import { TidyStatus } from '../components/Tidy'
import { ExportStatus } from '../components/ContentExport'
import { Dialogs } from '../components/Dialogs'
import { shortcuts } from './keyboard'

const idleDelay = 4000
function useIdleControls(paused: boolean) {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    setIdle(false)
    if (paused) return
    let last = performance.now()
    let timer = window.setTimeout(check, idleDelay)
    function check() {
      const remaining = idleDelay - (performance.now() - last)
      if (remaining > 0) timer = window.setTimeout(check, remaining)
      else {
        timer = 0
        setIdle(true)
      }
    }
    function activity() {
      last = performance.now()
      if (timer) return
      setIdle(false)
      timer = window.setTimeout(check, idleDelay)
    }
    const controller = new AbortController()
    for (const type of ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'focusin'])
      window.addEventListener(type, activity, {
        capture: true,
        passive: true,
        signal: controller.signal,
      })
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [paused])
  return idle && !paused
}

function Canvas() {
  const host = useRef<HTMLDivElement>(null)
  const nodes = useBoard((s) => s.scene.nodes)
  const empty = useMemo(() => !Object.keys(nodes).length, [nodes])
  const hidden = useBoard((s) => s.hidden)
  const overview = useBoard((s) => s.overview)
  const busy = useBoard((s) => !!(s.panel || s.editing || s.overview))
  const idle = useIdleControls(hidden || busy)
  useEffect(() => presentBoard(host.current!, new FlowRenderer()), [])
  useEffect(shortcuts, [])
  return (
    <>
      <div ref={host} className="absolute inset-0" />
      <Labels />
      {empty && (
        <section className="welcome">
          <h1>What’s on your mind?</h1>
          <p>Double-click anywhere to start a note.</p>
        </section>
      )}
      {!hidden ? (
        <div className={idle ? 'canvas-controls idle' : 'canvas-controls'}>
          <Sidebar />
          <Controls />
        </div>
      ) : (
        <button className="restore panel small" onClick={toggleControls}>
          Show controls
        </button>
      )}
      <SaveState />
      <TidyStatus />
      <ExportStatus />
      {overview && <Minimap overview={overview} />}
      <Dialogs />
    </>
  )
}
export function App() {
  const ready = useBoard((s) => !!s.canvas),
    error = useBoard((s) => s.error)
  return (
    <MotionConfig reducedMotion="user">
      <IconContext.Provider value={{ weight: 'light', size: 16 }}>
        <main>
          {ready ? <Canvas /> : <div className="welcome">{error || 'Opening workspace…'}</div>}
        </main>
      </IconContext.Provider>
    </MotionConfig>
  )
}
