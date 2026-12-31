# Plan

**Status:** v1.0.0 released (Phases 0–9). Tested headless & on 8 live sites in Chromium on a Mac; Firefox build & `web-ext lint` pass (0 errors); a run in a real Firefox is still to do. Team rollout, Mozilla signing & the 2-week feedback round are left to the owner.

## Done
- [x] Product brief & locked decisions (see CLAUDE.md)
- [x] Architecture chosen: content script + side panel, pure logic in `core/`
- [x] `core/stack-rules.json`: 47 designer-focused detection rules (validated: JSON, regexes, references)
- [x] `core/detect.ts`: pure matcher with confidence scores, `implies` & `requires` (passes `tsc --strict`)
- [x] `utils/collect.ts`: page signal collector + MAIN-world `checkGlobals` (passes `tsc --strict`)

## Phase 0: Setup (S)
- [x] Init WXT project (TypeScript, vanilla side panel) in this folder, keeping `core/` & `utils/`
- [x] Entrypoints: `background.ts`, `content.ts`, `sidepanel/`
- [x] `Alt+Shift+D` opens the side panel & activates the content script (verified in Chrome)
- [ ] Verify builds load in Chrome & Firefox (Chrome ✓, Firefox pending)
- **Done when:** an empty panel opens in both browsers via the shortcut

## Phase 1: Stack tab (S)
- [x] Wire `collect.ts` + MAIN-world `checkGlobals` + `detect.ts` into a "Stack" tab
- [x] Show results grouped by category, with confidence & evidence
- [ ] Run on the test sites below; tune weights; fix false positives & misses
- **Done when:** detection on all test sites matches manual verification

## Phase 2: Inspector (M)
- [x] Shadow-root overlay (hover outline, click to pin)
- [x] Hover box model (margin, border, padding, size)
- [x] Measure distance between 2 elements
- [x] Typography: rendered family, weight, size, line-height, letter-spacing, colour (hex + OKLCH)
- [x] Colour: eyedropper (Chromium only; Firefox lacks the EyeDropper API) + text/background contrast ratio
- [x] Shortcuts `I M T C`, `Esc` exits (`L` layout moves to Phase 4 with the layout tools)
- **Done when:** it replaces WhatFont & the ruler extension in daily use

## Phase 3: Token Extractor (L)
- [x] Collect computed styles of visible elements; read existing CSS custom properties first
- [x] Clustering in a Web Worker (`core/`): colours (merge near-duplicates, group by role), spacing base unit & scale, type ramp, radius, shadows, breakpoints
- [x] Review panel: tokens with usage counts & editable names
- [x] Export: W3C Design Tokens JSON, CSS variables, Tailwind config (v4 `@theme` & v3 config)
- **Done when:** extracted tokens for a known system (e.g. getbootstrap.com) match its real values

## Phase 4: Summary, audit & copy (M)
- [x] Page summary: every font, colour & spacing value with counts
- [x] Off-scale audit against the inferred scale (+ near-duplicate colours, one-off font sizes, WCAG AA contrast; click to highlight)
- [x] Copy element as CSS or Tailwind; layout (flex/grid, `L`) & icon tools (copy inline SVG)
- **Done when:** an engineer uses it in a design QA review

## Phase 5: Team rollout (S)
- [x] UI polish: token-based panel styles (type, spacing, colour, light/dark), bundled Inter & JetBrains Mono, restyled overlay tooltip
- [x] Distribution: icon, v0.1.0 → v1.0.0, INSTALL.md, tag-triggered release workflow (zips + optional unlisted-signed Firefox .xpi)
- [x] Feedback channel: panel Feedback link + issue forms (feedback, bug) that ask the success-metric questions
- [x] Public release prep: permanent add-on ID, privacy policy, reviewer build notes, licence, release workflow with signed Firefox .xpi
- [ ] Public release: make the repo public, submit to Mozilla Add-ons, tag v1.0.1 (owner)
- [ ] Distribute to the team; collect feedback for 2 weeks
- [ ] Success metrics: replaces ≥3 extensions; any value in ≤2 keystrokes

## Phase 6: Daily-use quick wins (M)
- [x] Click to copy any value in a chosen format: HEX, RGB, HSL, OKLCH, Tailwind; px, rem, Tailwind (`F` cycles colour format)
- [x] Check against your design system: import W3C Design Tokens JSON, Tailwind v3 config or v4 `@theme`/CSS variables (or use extracted tokens); Summary flags off-system colours, spacing, font sizes, radii & fonts with coverage %
- [x] Contrast: ratio on hover (red tip when failing), nearest passing design-system token + lightness-only fix, flag all failing text
- [x] Real-site e2e (8 sites) & fixes: lab/oklab/display-p3 colours, gradient & hidden text, font variants
- [x] Triage: Top 5 issues, Must fix / Should fix / Minor sections, dismiss per site (saved locally)
- [x] On-page hint bar shrinks after 3.5s & moves to the top when the pointer nears it
- [x] Live test on 8 sites (Mac, Chromium)
- **Done when:** a QA pass against the team's tokens needs no other tool

## Phase 7: Speed tools (M)
- [x] Ruler & distance: hold `Alt` in any inspector mode for Figma-style redlines from the pinned (or first hovered) element to the next; over the same element, gaps to its parent; sizes shown; `Alt`+click sends the measurement to the panel
- [x] Command palette: `⌘K` / `Ctrl+K` in the panel (every action, fuzzy search) & on the page while inspecting (same commands, run by the panel)
- [x] Grid & baseline overlay: `G` cycles 12 columns (fitted to the page's centred max-width container, columns & gutter editable) → 8 px grid → 4 px grid → 8 px baseline → 4 px baseline → off; `Esc` hides
- [x] Live test on 8 sites (Mac, Chromium)
- **Done when:** a redline, a grid check or any action takes one keystroke from the page

## Phase 8: Handoff tools (M)
- [x] Spec sheet export (`X`): pinned component as one-page Markdown: size, spacing, type, colour (hex + OKLCH), tokens from its `var()` rules, :hover/:focus/:active/:disabled states, instances & variant classes; design-system token names when imported
- [x] Visual edit mode (`V`): edit text, colours, type, padding, margin, gap, radius & opacity live; ↑↓ nudge; copy as CSS diff or CSS; reset element or all
- [x] Breakpoint preview (`B`): page at 375/768/1440 px (editable) side by side in sandboxed same-origin frames; font-size & spacing scale per width & every value that changes
- [x] Asset grabber (`Shift+A`): images (largest srcset), inline & file SVGs (cleaned, `<use>` inlined), favicons, og:image, CSS backgrounds; one-click .zip; no new permission (cross-origin files the browser blocks are listed in assets.txt)
- [x] Font licences (Stack tab): source (Google Fonts, Bunny, Fontsource, Adobe, Font Awesome, Monotype, self-hosted, system) & licence from the host or the bundled Google Fonts list (`core/font-licences.json`, from npm google-font-metadata); "Unknown" when the page doesn't reveal it
- [x] Live test on 8 sites (Mac, Chromium)
- **Done when:** a component's spec, a CSS tweak, a responsive check or the page's assets each take one keystroke

## Phase 9: Capture & Figma (M)
- [x] Screenshots (`Shift+P` / Handoff tab): pinned element, full page (stitched; fixed bars appear once) or visible area; 1x up to the screen's pixel density; transparent background for elements (white/black difference matting); copy or download PNG
- [x] Moodboard (`P`): collect elements from any page with picture, colours, font, CSS & a note (stored locally); export as .zip with images, board.md, board.html & board.json
- [x] Push to Figma: Tokens export "Figma variables (plugin)" + `figma-plugin/` (Import plugin from manifest; no network, no keys) creating a collection with colour, spacing, radius, font, type & breakpoint variables; re-import updates
- [x] Live test on 8 sites (Mac, Chromium); Figma plugin tested against a mocked Figma API
- [ ] Try the plugin in real Figma
- **Done when:** a component goes from the page to a board, a PNG or Figma variables in one keystroke

## Later
- v2: full-stack detection, optional multi-page CLI
- v3: store releases, licence choice (MIT vs GPL), Safari if demanded

## Test sites (verify expected stack by hand before tuning)
| Site | Expected |
|---|---|
| framer.com | Framer |
| webflow.com | Webflow |
| ui.shadcn.com | shadcn/ui, Tailwind, Radix |
| tailwindcss.com | Tailwind |
| mui.com | MUI, Emotion |
| getbootstrap.com | Bootstrap |
| mantine.dev | Mantine |
| ant.design | Ant Design |
| wordpress.org | WordPress |
| gsap.com | GSAP |
| lucide.dev | Lucide |

## Open decisions
- Extension name
- ~~Licence for public release~~ MIT (decided 2026-12-31)
