async function checkShell() {
  const workers = navigator.serviceWorker
  const registration = await workers.register('/sw.js')
  const worker = registration.active ?? registration.waiting ?? registration.installing
  if (!worker) return false
  // ServiceWorkerContainer.ready never rejects on a failed installation.
  if (worker.state !== 'activated') {
    const { promise, resolve } = Promise.withResolvers<boolean>()
    const changed = () => {
      if (worker.state === 'activated' || worker.state === 'redundant')
        resolve(worker.state === 'activated')
    }
    worker.addEventListener('statechange', changed)
    changed()
    const activated = await promise
    worker.removeEventListener('statechange', changed)
    if (!activated) return false
  }
  if (worker !== workers.controller) return false

  const { port1, port2 } = new MessageChannel()
  const { promise, resolve } = Promise.withResolvers<boolean>()
  const timeout = setTimeout(() => resolve(false), 5000)
  try {
    port1.onmessage = ({ data }) =>
      resolve(data === document.documentElement.dataset.shell && worker === workers.controller)
    worker.postMessage('shell-version', [port2])
    return await promise
  } finally {
    clearTimeout(timeout)
    port1.close()
  }
}

export async function setupOffline() {
  const ready = await checkShell().catch(() => false)
  document.documentElement.dataset.offline = ready ? 'ready' : 'failed'
}
