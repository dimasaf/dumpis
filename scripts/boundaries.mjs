import { globSync, readFileSync } from 'node:fs'
for (const file of globSync('src/**/*.{ts,tsx,css}')) {
  const source = readFileSync(file, 'utf8')
  if (!file.startsWith('src/renderers/react-flow/') && source.includes('@xyflow/'))
    throw Error(file + ' imports the renderer')
  if (
    /^src\/(domain|geometry)\//.test(file) &&
    /['"](?:react|zustand|@phosphor-icons|(?:\.\.\/)+(?:components|app|renderers|editor|state|storage))/.test(
      source,
    )
  )
    throw Error(file + ' violates the domain boundary')
}
