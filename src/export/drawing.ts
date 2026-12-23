import type { Asset, Box, Point } from '../domain/model'

export type Drawing =
  | (Box & { kind: 'rect'; fill: string; radius: number })
  | (Box & { kind: 'image'; asset: Asset })
  | (Point & { kind: 'text'; text: string; fill: string; font: string; width: number })
  | { kind: 'path'; d: string; stroke: string }

export async function pause(signal: AbortSignal) {
  const { promise, resolve } = Promise.withResolvers<void>()
  setTimeout(resolve, 0)
  await promise
  signal.throwIfAborted()
}

function context(width: number, height: number) {
  if (typeof OffscreenCanvas !== 'undefined')
    return new OffscreenCanvas(width, height).getContext('2d')
  if (typeof document !== 'undefined') {
    const surface = document.createElement('canvas')
    surface.width = width
    surface.height = height
    return surface.getContext('2d')
  }
}

export function ruler() {
  const ctx = context(1, 1)
  return (text: string, font: string) => {
    // SVG can also run in workers without OffscreenCanvas. Its textLength enforces these advances.
    if (!ctx) {
      let width = 0
      for (const c of text) width += c > '\u00ff' ? 16 : 9
      return width
    }
    ctx.font = font
    return ctx.measureText(text).width
  }
}

function xml(text: string) {
  return text
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '\ufffd')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

async function embed(parts: BlobPart[], asset: Asset, id: number, signal: AbortSignal) {
  if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(asset.mime)) throw Error('Unsupported image type.')
  parts.push(
    `<defs><image id="i${id}" width="1" height="1" preserveAspectRatio="none" xlink:href="data:${asset.mime};base64,`,
  )
  // Encode in multiples of three so only the last chunk has padding.
  const step = 3 * 8192
  for (let i = 0; i < asset.original.size; i += step * 32) {
    const bytes = new Uint8Array(await asset.original.slice(i, i + step * 32).arrayBuffer())
    signal.throwIfAborted()
    for (let j = 0; j < bytes.length; j += step)
      parts.push(btoa(String.fromCharCode(...bytes.subarray(j, j + step))))
  }
  parts.push('"/></defs>')
}

export async function svg(box: Box, layers: Drawing[][], signal: AbortSignal) {
  const { x, y, width, height } = box
  const parts: BlobPart[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}" xml:space="preserve">`,
  ]
  const ids = new Map<Asset, number>()
  let count = 0
  for (const layer of layers) {
    for (const op of layer) {
      if (++count % 1024 === 0) await pause(signal)
      switch (op.kind) {
        case 'rect':
          parts.push(
            `<rect x="${op.x}" y="${op.y}" width="${op.width}" height="${op.height}" rx="${op.radius}" fill="${op.fill}"/>`,
          )
          break
        case 'path':
          parts.push(
            `<path d="${op.d}" fill="none" stroke="${op.stroke}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`,
          )
          break
        case 'text':
          parts.push(
            `<text x="${op.x}" y="${op.y}" fill="${op.fill}" style="font:${op.font}" textLength="${op.width}" lengthAdjust="spacingAndGlyphs">${xml(op.text)}</text>`,
          )
          break
        case 'image': {
          let id = ids.get(op.asset)
          if (id === undefined) {
            id = ids.size
            ids.set(op.asset, id)
            await embed(parts, op.asset, id, signal)
          }
          parts.push(
            `<use xlink:href="#i${id}" transform="translate(${op.x} ${op.y}) scale(${op.width} ${op.height})"/>`,
          )
          break
        }
      }
    }
  }
  parts.push('</svg>')
  return new Blob(parts, { type: 'image/svg+xml' })
}

export async function png(box: Box, layers: Drawing[][], signal: AbortSignal) {
  const scale = Math.min(
    2,
    8192 / Math.max(box.width, box.height),
    Math.sqrt(16_000_000 / (box.width * box.height)),
  )
  const ctx = context(
    Math.max(1, Math.floor(box.width * scale)),
    Math.max(1, Math.floor(box.height * scale)),
  )
  if (!ctx) throw Error('PNG export needs canvas support. Try SVG instead.')
  const surface = ctx.canvas
  ctx.scale(surface.width / box.width, surface.height / box.height)
  ctx.translate(-box.x, -box.y)
  ctx.lineWidth = 1.5
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  let count = 0
  try {
    for (const layer of layers) {
      for (const op of layer) {
        if (++count % 512 === 0) await pause(signal)
        switch (op.kind) {
          case 'rect':
            ctx.fillStyle = op.fill
            ctx.beginPath()
            ctx.roundRect(op.x, op.y, op.width, op.height, op.radius)
            ctx.fill()
            break
          case 'path':
            ctx.strokeStyle = op.stroke
            ctx.stroke(new Path2D(op.d))
            break
          case 'text':
            ctx.font = op.font
            ctx.fillStyle = op.fill
            ctx.fillText(op.text, op.x, op.y)
            break
          case 'image': {
            const bitmap = await createImageBitmap(op.asset.original)
            try {
              signal.throwIfAborted()
              ctx.drawImage(bitmap, op.x, op.y, op.width, op.height)
            } finally {
              bitmap.close()
            }
            break
          }
        }
      }
    }
    let blob: Blob | null
    if ('convertToBlob' in surface) blob = await surface.convertToBlob({ type: 'image/png' })
    else {
      const { promise, resolve } = Promise.withResolvers<Blob | null>()
      surface.toBlob(resolve, 'image/png')
      blob = await promise
    }
    signal.throwIfAborted()
    if (!blob) throw Error('PNG encoding failed. Try SVG instead.')
    return blob
  } finally {
    surface.width = surface.height = 0
  }
}
