export async function derive(file: Blob) {
  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  try {
    if (width * height > 60000000) throw Error('Image is too large')
    const sizes: Record<number, Blob> = {}
    for (const size of [128, 512, 1024]) {
      const scale = size / Math.max(width, height)
      if (scale >= 1 || typeof OffscreenCanvas === 'undefined') continue
      const canvas = new OffscreenCanvas(
        Math.max(1, Math.round(width * scale)),
        Math.max(1, Math.round(height * scale)),
      )
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      sizes[size] = await canvas.convertToBlob({ type: 'image/webp', quality: 0.88 })
    }
    return { sizes, width, height }
  } finally {
    bitmap.close()
  }
}
if (typeof self !== 'undefined' && typeof document === 'undefined')
  self.onmessage = async ({ data }) => {
    try {
      postMessage(await derive(data))
    } catch {
      postMessage(null)
    }
  }
