export async function seedMedia(page, plan) {
  return page.evaluate(async ({ notes, edges, images }) => {
    const request = (req) =>
      new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
    const db = await request(indexedDB.open(sessionStorage.getItem('loosely-guest') || 'loosely'))
    try {
      const { activeWorkspaceId: workspaceId, lastCanvasId: canvasId } = await request(
        db.transaction('settings').objectStore('settings').get('local'),
      )
      const date = '2026-01-01T00:00:00.000Z'
      const base = { workspaceId, createdAt: date, updatedAt: date, rev: 1 }
      const member = { ...base, canvasId }
      const extraId = (n) => '00000000-0042-4000-8001-' + String(n + 1).padStart(12, '0')
      const groups = new Map()
      const byId = new Map()
      // Fold long spread layouts below the viewport so fit-all can reach them at the 2% floor.
      const fold = notes.at(-1).y > 37000
      const strip = 190 * 178
      for (const row of notes) {
        if (fold && row.y >= strip) {
          row.x += Math.floor(row.y / strip) * 5 * 286
          row.y = (row.y % strip) + 6 * 178
        }
        byId.set(row.id, row)
        if (!groups.has(row.group))
          groups.set(row.group, {
            ...member,
            table: 'groups',
            id: extraId(row.group),
            name: 'Group ' + (row.group + 1),
            order: row.group,
            palette: row.group + 1,
            mainNodeId: row.id,
          })
      }

      // Keep one raster per resolution, encode sequentially, and only retain compressed blobs.
      const surfaces = new Map()
      function surface(width, height) {
        const key = `${width}x${height}`
        if (!surfaces.has(key)) {
          const canvas = new OffscreenCanvas(width, height)
          surfaces.set(key, canvas.getContext('2d', { alpha: false, willReadFrequently: true }))
        }
        return surfaces.get(key)
      }
      const assets = []
      const inline = new Map()
      const standalone = []
      for (const [i, image] of images.entries()) {
        const { id, width, height, caption, owner } = image
        const ratio = width / height
        const ctx = surface(width, height)
        ctx.fillStyle = `hsl(${137 * i} 42% 38%)`
        ctx.fillRect(0, 0, width, height)
        ctx.fillStyle = `hsl(${137 * i + 70} 65% 78%)`
        // Encode the ordinal in the pixels, not just the asset metadata.
        for (let bit = 0; bit < 10; bit++) {
          const h = (i + 1) & (1 << bit) ? height * 0.7 : height * 0.3
          ctx.fillRect(((bit + 1) * width) / 12, height - h, width / 16, h)
        }
        const original = await ctx.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 })
        const sizes = {}
        for (const tier of [128, 512, 1024]) {
          const scale = tier / Math.max(width, height)
          if (scale >= 1) continue
          const thumb = surface(Math.round(width * scale), Math.round(height * scale))
          thumb.drawImage(ctx.canvas, 0, 0, thumb.canvas.width, thumb.canvas.height)
          sizes[tier] = await thumb.canvas.convertToBlob({ type: 'image/webp', quality: 0.88 })
        }
        assets.push({
          ...base,
          id,
          original,
          mime: original.type,
          bytes: original.size,
          width,
          height,
          alt: caption,
          sizes,
        })
        if (image.embedded) {
          inline.set(owner, { type: 'image', attrs: { src: id, width: 192, alt: caption, ratio } })
        } else {
          // Sample the whole layout, not just the first N owners. Keep the right pan gutter clear.
          const slot = notes[Math.floor((i * notes.length) / images.length)]
          standalone.push({
            ...member,
            table: 'nodes',
            id: extraId(notes.length + i),
            groupId: groups.get(byId.get(owner).group).id,
            x: slot.x + 48,
            y: 88 + Math.max(slot.y, Math.round((1200 * i) / images.length)),
            width: 192,
            payload: { kind: 'image', assetId: id, ratio, caption },
          })
        }
      }
      for (const ctx of surfaces.values()) ctx.canvas.width = 0

      // Encoding yields to the browser, so open the atomic write only after it finishes.
      const tables = ['nodes', 'edges', 'groups', 'assets', 'settings']
      const tx = db.transaction(tables, 'readwrite')
      const nodes = tx.objectStore('nodes')
      const settings = tx.objectStore('settings')
      const prefs = settings.get('local')
      prefs.onsuccess = () => settings.put({ ...prefs.result, sidebar: false })
      for (const group of groups.values()) tx.objectStore('groups').add(group)
      for (const asset of assets) tx.objectStore('assets').add(asset)
      for (const card of standalone) nodes.add(card)
      for (const { id, x, y, group, text, check } of notes) {
        const p = { type: 'paragraph', content: [{ type: 'text', text }] }
        const content = check
          ? [
              {
                type: 'taskList',
                content: [{ type: 'taskItem', attrs: { checked: false }, content: [p] }],
              },
            ]
          : [p]
        if (inline.has(id)) content.push(inline.get(id))
        nodes.add({
          ...member,
          id,
          table: 'nodes',
          groupId: groups.get(group).id,
          x,
          y,
          width: 240,
          payload: { kind: 'note', doc: { type: 'doc', content } },
        })
      }
      let crossGroupEdges = 0
      for (const [i, { id, source, target }] of edges.entries()) {
        const from = byId.get(source)
        const to = byId.get(target)
        if (from.group !== to.group) crossGroupEdges++
        const right = from.x <= to.x
        tx.objectStore('edges').add({
          ...member,
          table: 'edges',
          id,
          sourceId: source,
          targetId: target,
          sourceSide: right ? 'right' : 'left',
          targetSide: right ? 'left' : 'right',
          direction: ['forward', 'both', 'none'][i % 3],
          ...(i % 10 === 0 && { label: 'Connection ' + (i + 1) }),
        })
      }
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onabort = () => reject(tx.error)
      })

      const read = db.transaction(tables)
      const index = (table) => read.objectStore(table).index('workspaceId')
      const [cards, stored, groupCount, edgeCount] = await Promise.all([
        request(index('nodes').getAll(workspaceId)),
        request(index('assets').getAll(workspaceId)),
        request(index('groups').count(workspaceId)),
        request(index('edges').count(workspaceId)),
      ])
      const stats = {
        nodes: cards.length,
        notes: 0,
        taskLists: 0,
        standalone: 0,
        embedded: 0,
        groups: groupCount,
        edges: edgeCount,
        crossGroupEdges,
        assets: stored.length,
        resolutions: {},
        tiers: {},
        originalBytes: 0,
        derivativeBytes: 0,
      }
      const unreferenced = new Set()
      for (const asset of stored) {
        unreferenced.add(asset.id)
        const key = `${asset.width}x${asset.height}`
        stats.resolutions[key] = (stats.resolutions[key] ?? 0) + 1
        stats.originalBytes += asset.original.size
        for (const [tier, blob] of Object.entries(asset.sizes)) {
          stats.tiers[tier] = (stats.tiers[tier] ?? 0) + 1
          stats.derivativeBytes += blob.size
        }
      }
      for (const { payload } of cards) {
        if (payload.kind === 'image') {
          stats.standalone++
          unreferenced.delete(payload.assetId)
        } else {
          stats.notes++
          for (const block of payload.doc.content) {
            if (block.type === 'taskList') stats.taskLists++
            if (block.type === 'image') {
              stats.embedded++
              unreferenced.delete(block.attrs.src)
            }
          }
        }
      }
      const expected = {
        notes: notes.length,
        taskLists: notes.filter((n) => n.check).length,
        groups: groups.size,
        edges: edges.length,
        assets: images.length,
        embedded: images.filter((image) => image.embedded).length,
        standalone: standalone.length,
      }
      for (const [key, count] of Object.entries(expected))
        if (stats[key] !== count) throw Error(`Stored ${stats[key]} ${key}, expected ${count}`)
      if (unreferenced.size) throw Error(`${unreferenced.size} assets have no card`)
      return { ...stats, mediaBytes: stats.originalBytes + stats.derivativeBytes }
    } finally {
      db.close()
    }
  }, plan)
}
