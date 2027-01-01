import { createHash } from 'node:crypto'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

function integrity(source: string | Uint8Array) {
  return 'sha256-' + createHash('sha256').update(source).digest('base64')
}

const offlineShell: Plugin = {
  name: 'dumpis-offline-shell',
  apply: (_, { command, mode }) => command === 'build' && mode === 'production',
  enforce: 'post',
  buildStart() {
    this.emitFile({ type: 'chunk', id: './src/workers/shell.ts', fileName: 'sw.js' })
  },
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const html = bundle['index.html']
      const worker = bundle['sw.js']
      if (html?.type !== 'asset' || typeof html.source !== 'string' || worker?.type !== 'chunk')
        throw Error('Missing offline shell entry')

      // Include lazy workers and fonts, and reject mixed builds during a rolling deploy.
      const assets: Record<string, string> = {}
      for (const name of Object.keys(bundle).sort()) {
        if (!name.startsWith('assets/') || name.endsWith('.map')) continue
        const file = bundle[name]
        assets['/' + name] = integrity(file.type === 'chunk' ? file.code : file.source)
      }
      const version = createHash('sha256')
        .update(worker.code)
        .update(html.source)
        .update(JSON.stringify(assets))
        .digest('hex')
      html.source = html.source.replace('<html ', `<html data-shell="${version}" `)
      assets['/index.html'] = integrity(html.source)
      worker.code = `const __SHELL__ = ${JSON.stringify({ version, assets })};\n${worker.code}`
    },
  },
}

export default defineConfig({
  plugins: [react(), tailwind(), offlineShell],
  server: { proxy: { '/api': `http://127.0.0.1:${process.env.PORT || 3000}` } },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'editing',
              test: /node_modules\/(?:@tiptap|prosemirror-|orderedmap|rope-sequence|w3c-keyname)/,
            },
            { name: 'flow', test: /node_modules\/(?:@xyflow|d3-)/ },
            { name: 'motion', test: /node_modules\/(?:motion|framer-motion)/ },
            { name: 'zip', test: /node_modules\/fflate\// },
          ],
        },
      },
    },
  },
})
