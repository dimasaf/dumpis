# Working on loosely

Read the four numbered documents in docs/, the five mockups, implementation status and architecture decisions before changing behavior. Preserve the original handoff. Update the status and performance report after each increment.

- Use strict TypeScript, English copy and small modules. Use Node 24 and the Bun version in package.json. Install with bun install --frozen-lockfile.
- Keep React Flow imports in src/renderers/react-flow only. The renderer receives scenes and emits intents. Keep the domain and geometry independent of UI, storage and rendering packages. Keep React Flow objects and temporary URLs out of IndexedDB.
- Route graph changes through commands, store inverses and persist related records in one revision-checked transaction. Only report a successful save after pending writes settle. Preserve the user's draft on failure. Never upload notes or images implicitly.
- Keep one live Tiptap instance. Use static previews for inactive cards. Test the caret after resize, typing, composition and camera gestures. Keep selected and editing records alive during culling.
- Start production empty. Keep visual fixtures in tests. Use local Geist, Phosphor icons, the exact palette, moving dot grid, floating controls and reduced-motion behavior. Avoid branding and fixed headers.
- Run bun run dev for local work. Verify with bun run typecheck, bun run lint, bun run test, bun run build and bun run e2e. Install Chromium with bunx playwright install chromium if needed. Inspect the three screen sizes in docs/screens.
- Run bun run benchmark for production-mode text measurements. Keep raw samples, label proxies and separate dense results. Do not claim the release gate before the full protocol passes. Rebuild normally after benchmarks.
- Next work is M2. Maintain the DOM/SVG renderer until reproducible profiling evidence justifies an experiment. Leave cloud sync disabled.
