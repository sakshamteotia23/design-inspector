# Building from source (for add-on reviewers)

Every shipped file is generated from this source by open-source tools running locally. No code is obfuscated; Vite (through [WXT](https://wxt.dev)) bundles & minifies the TypeScript.

## Environment
- Linux, macOS or Windows; x64 or ARM64
- Node.js 24 with its bundled npm (Node 22 also works): https://nodejs.org
- Network access to registry.npmjs.org for `npm ci`. Exact versions are pinned in `package-lock.json`

## Build the Firefox package
Run in the folder that holds `package.json`:
```sh
npm ci
npm run build:firefox
```
Output: `.output/firefox-mv3/`. Compare it with the unpacked add-on.

**Versions with a fourth number** (e.g. `1.0.1.1`) are the self-distributed builds attached to GitHub Releases. The code is identical; only the manifest version differs, because Mozilla needs a unique version per channel. Build those with the last number as `BUILD_REV`:
```sh
BUILD_REV=1 npm run build:firefox
```

## Third-party content
- Fonts: Inter & JetBrains Mono (SIL OFL 1.1), from `@fontsource-variable/*` on npm. Licences: `public/licenses/`
- `core/font-licences.json`: font name to licence list, from npm `google-font-metadata`
- `core/tailwind-palette.json`: Tailwind CSS default colour values
- No remote code is loaded or executed

## Where to look
- `entrypoints/background.ts`: shortcut, message routing, script injection
- `entrypoints/content.ts` & `utils/`: page overlay & readers
- `entrypoints/sidepanel/`: the panel
- `core/`: pure functions with no browser APIs
