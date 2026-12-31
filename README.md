# Design Inspector

Keyboard-first browser extension for designers: inspect spacing, type, colour & layout on any live page, extract design tokens (W3C, CSS, Tailwind, Figma variables), audit consistency & detect the design stack. Chromium & Firefox from one codebase. No backend, no accounts, nothing leaves the browser.

## What it does
- **Inspect:** box model, measure, hold `Alt` for redlines, type, colour (hex + OKLCH, contrast), layout, grid & baseline overlay (`G`)
- **Tokens & audit:** extract colour, spacing, radius, type & breakpoint tokens; page summary; off-scale & contrast audit; check against your design system
- **Handoff:** spec sheet (`X`), visual edit with CSS diff (`V`), breakpoint preview (`B`), asset grabber (`Shift+A`), font sources & licences, screenshots (`Shift+P`), moodboard (`P`)
- **Figma:** export "Figma variables (plugin)" from the Tokens tab & import it with the bundled [Figma plugin](figma-plugin/README.md)
- **Everywhere:** `⌘K`/`Ctrl+K` command palette, `Esc` always exits

## Install
Get the files from the [latest release](https://github.com/sakshamteotia23/design-inspector/releases/latest).

- **Firefox 140+ & LibreWolf:** open `design-inspector-<version>-firefox-signed.xpi` in the browser & confirm.
- **Brave, Chrome, Edge, Arc:** unzip `design-inspector-<version>-chrome.zip` into a folder you will keep, open the browser's extensions page, turn on **Developer mode**, click **Load unpacked** & pick the folder.

Then press `Alt+Shift+D` (Mac: `⌥⇧D`) on any page. Full steps, updates & shortcut fixes: [INSTALL.md](INSTALL.md)

- **Privacy:** [PRIVACY.md](PRIVACY.md) (no data collected)
- **Build from source:** [BUILDING.md](BUILDING.md)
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
Bump `version` in `package.json` & `package-lock.json` (`npm version <x.y.z> --no-git-tag-version`), merge to `main`, then tag:
```sh
git tag v1.0.1 && git push origin v1.0.1
```
The *Release* workflow checks that the tag matches `package.json`, builds both browsers & the Figma plugin, then attaches everything to a GitHub Release.

**Signed Firefox `.xpi`:** needs repo secrets `AMO_JWT_ISSUER` & `AMO_JWT_SECRET` (addons.mozilla.org → Developer Hub → Manage API Keys). It is signed on Mozilla's *unlisted* channel as `<version>.1`, because a version number can be used only once across the listed & unlisted channels. Upload the plain `-firefox.zip` & `-sources.zip` from the same release to the public Mozilla listing.

## Licence
[MIT](LICENSE). Bundled fonts: SIL OFL 1.1 (`public/licenses/`).
