import { expect, type Page } from '@playwright/test'

// Copy the isolated test profile's blank notebook in the original IndexedDB format.
export async function legacy(page: Page) {
  await page.evaluate(async () => {
    function opened<T>(request: IDBRequest<T>) {
      const { promise, resolve, reject } = Promise.withResolvers<T>()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
      return promise
    }
    const source = await opened(indexedDB.open(sessionStorage.getItem('loosely-guest')!))
    const request = indexedDB.open('loosely', source.version)
    request.onupgradeneeded = () => {
      const schema = source.transaction(source.objectStoreNames)
      for (const name of Array.from(source.objectStoreNames)) {
        const original = schema.objectStore(name)
        const table = request.result.createObjectStore(name, { keyPath: original.keyPath })
        for (const key of Array.from(original.indexNames))
          table.createIndex(key, original.index(key).keyPath)
      }
    }
    const target = await opened(request)
    const names = ['settings', 'workspaces', 'canvases']
    const rows = await Promise.all(
      names.map((name) => opened(source.transaction(name).objectStore(name).getAll())),
    )
    const tx = target.transaction(names, 'readwrite')
    names.forEach((name, i) => tx.objectStore(name).add(rows[i][0]))
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    await promise
    source.close()
    target.close()
    sessionStorage.clear()
  })
  await page.reload()
  await expect(page.getByText('Local notebook', { exact: true })).toBeVisible()
}
