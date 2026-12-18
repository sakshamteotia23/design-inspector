# Design Inspector (working title)

Keyboard-first browser extension for designers: inspect spacing, type, colour & layout on any live page, extract design tokens (W3C, CSS, Tailwind, Figma variables), audit consistency & detect the design stack. Chromium & Firefox from one codebase. No backend, no accounts, nothing leaves the browser.

## What it does (v1.0)
- **Inspect:** box model, measure, hold `Alt` for redlines, type, colour (hex + OKLCH, contrast), layout, grid & baseline overlay (`G`)
- **Tokens & audit:** extract colour, spacing, radius, type & breakpoint tokens; page summary; off-scale & contrast audit; check against your design system
- **Handoff:** spec sheet (`X`), visual edit with CSS diff (`V`), breakpoint preview (`B`), asset grabber (`Shift+A`), font sources & licences, screenshots (`Shift+P`), moodboard (`P`)
- **Figma:** export "Figma variables (plugin)" from the Tokens tab & import it with the bundled [Figma plugin](figma-plugin/README.md)
- **Everywhere:** `⌘K`/`Ctrl+K` command palette, `Esc` always exits

- **Install:** [INSTALL.md](INSTALL.md)
- **Plan & status:** [PLAN.md](PLAN.md)
- **Contributor notes:** [CLAUDE.md](CLAUDE.md)

## Develop
```sh
npm install
npm run dev            # Chrome
npm run dev:firefox
npx tsc --noEmit       # before calling a task done
```

## Release
Bump `version` in `package.json`, merge to `main`, then tag:
```sh
git tag v1.0.0 && git push origin v1.0.0
```
The *Release* workflow builds both zips plus the Figma plugin zip & attaches them to a GitHub Release. To also get a signed Firefox `.xpi`, add repo secrets `AMO_JWT_ISSUER` & `AMO_JWT_SECRET` (from addons.mozilla.org → Developer Hub → API keys); the build is signed as *unlisted*, so it is not public on AMO.
