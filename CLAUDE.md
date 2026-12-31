# Design Inspector Extension (working title)

All-in-one, keyboard-first browser extension that reads design properties on any live webpage (spacing, typography, colour, icons, layout), extracts design tokens from it & detects the designer-relevant tech stack. Built by a product designer for themself & their team's engineers. Replaces WhatFont, ruler & colour-picker extensions.

Read `PLAN.md` before starting work. Update its checkboxes & "Status" when a task is done.

## Locked decisions
- **Cost:** minimal. No backend, no accounts, no paid services.
- **Browsers:** Chromium (Chrome, Brave, Edge, Arc) + Firefox/LibreWolf from one codebase. Safari is out of scope until v3.
- **Release:** public via GitHub Releases & Mozilla Add-ons (Firefox add-on ID is permanent: never change it). Keep it store-ready: no data collection, minimal permissions.
- **Tokens:** extracted from the live page, not loaded from a file.
- **Stack detection:** designer-relevant only (site builders, UI libraries, styling, icons, fonts, motion). No backend/analytics/hosting in v1.
- **v2:** Figma variables plugin, full-stack detection. **v3:** stores, Safari.

## Architecture (split content script + side panel, laid out for reuse)
```
core/          Pure TS. NO browser/DOM APIs. Takes plain data in, returns plain data out.
               (detect.ts, stack-rules.json; later: clustering, token model, exporters)
utils/         Browser-side helpers (collect.ts gathers page signals)
entrypoints/   WXT entrypoints
  background.ts    shortcuts, message routing only; holds NO state (MV3 workers get killed)
  content.ts       overlay (hover, measure) + raw style collection
  sidepanel/       summary, Stack tab (+ font licences), Token Extractor, Handoff tab (spec, screenshots, moodboard, breakpoints, assets)
figma-plugin/   Figma plugin (plain JS, no build): imports the Tokens tab's "Figma variables" export as local variables
```
- Heavy work (clustering) runs in a Web Worker inside the side panel, never on the page thread.
- Do NOT use Chrome's Offscreen Documents API (Chrome-only).
- JS globals (e.g. `window.gsap`) are only visible from the page's MAIN world: inject `checkGlobals` via `browser.scripting.executeScript({ world: "MAIN" })`.
- Side panel: WXT maps the `sidepanel` entrypoint to Chrome `side_panel` & Firefox `sidebar_action`; verify both builds.

## Conventions
- TypeScript strict. Use WXT's `browser.*` API, never `chrome.*` directly.
- Overlay UI renders inside its own shadow root so page CSS can't leak in or out.
- Inspection must never change the page's layout or styles.
- Permissions: start with `activeTab`, `scripting`, `storage`, `sidePanel`. Ask before adding any other permission, especially `webRequest` or broad host permissions.
- Units: px & rem as the page uses them. Colours: hex + OKLCH.
- Keyboard first: every tool reachable without the mouse; `Esc` always exits.
- Detection rules live in `core/stack-rules.json`; edit rules there, not in code.

## Shortcuts
`Alt+Shift+D` toggle · `I` inspect · `M` measure · `T` type · `C` colour · `L` layout · `V` visual edit · `S` summary · `A` audit · `Shift+C` copy code · `X` spec sheet · `B` breakpoint preview · `Shift+A` assets · `P` add to moodboard · `Shift+P` screenshot element · `H` handoff tab · `Esc` exit · `E` extract tokens · `D` stack detection · `R` rescan stack · `F` cycle copy colour format · `G` cycle grid overlay · hold `Alt` redline distances · `⌘K`/`Ctrl+K` command palette

## Commands
- `npm run dev` (Chrome) · `npm run dev:firefox`
- `npm run build` · `npm run build:firefox`
- `npm run zip` · `npm run zip:firefox`
- `npx tsc --noEmit` before calling a task done
