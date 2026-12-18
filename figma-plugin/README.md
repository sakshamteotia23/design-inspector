# Design Inspector Variables (Figma plugin)

Turns tokens extracted by the extension into local Figma variables: colours, spacing, radius, font families,
type sizes, weights & line heights, breakpoints. Runs only in your file: no network access, no API keys.

## Install (once, Figma desktop app)
1. Plugins → Development → **Import plugin from manifest…**
2. Pick `figma-plugin/manifest.json` from this repo (or from the `figma-plugin` folder in the release zip).

## Use
1. In the extension: **Tokens** tab → **Extract** → choose **Figma variables (plugin)** → **Copy** or **Download**.
2. In Figma: Plugins → Development → **Design Inspector Variables**, paste or choose the file, **Create variables**.

Variables go into a collection named after the site (e.g. `getbootstrap.com tokens`), grouped as `color/…`,
`spacing/…`, `radius/…`, `font/…`, `text/…`, `breakpoint/…`. Importing again updates variables with the same names.
