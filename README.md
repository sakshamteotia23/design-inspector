# Design Inspector (working title)

Keyboard-first browser extension for designers: inspect spacing, type, colour & layout on any live page, extract design tokens (W3C, CSS, Tailwind), audit consistency & detect the design stack. Chromium & Firefox from one codebase.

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
git tag v0.1.0 && git push origin v0.1.0
```
The *Release* workflow builds both zips & attaches them to a GitHub Release. To also get a signed Firefox `.xpi`, add repo secrets `AMO_JWT_ISSUER` & `AMO_JWT_SECRET` (from addons.mozilla.org → Developer Hub → API keys); the build is signed as *unlisted*, so it is not public on AMO.
