# dumpis

A spatial notebook for desktop browsers. Double-click the canvas to write, drop in images, and connect related ideas. Press `?` for shortcuts or hold `S` over a card to discover related notes.

**Guest notes disappear when you close the tab.** Reloading the same tab is safe. Before closing, choose **Export ZIP** or **Sign in & save** and wait for **Synced**. ZIP backups include unsent drafts and are not encrypted.

## Run locally

Use Node.js 24 and Bun 1.4.5.

```sh
bun install --frozen-lockfile
bun run dev
```

Open the URL printed by Vite. No account is required. For offline support, run `bun run build` followed by `bun run preview` and wait for **Available offline**.

[Accounts and self-hosting](docs/05-Accounts-and-Sync.md#self-hosting) · [Project status](docs/implementation-status.md) · [MIT license](LICENSE)
