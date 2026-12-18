# Installing Design Inspector (v1.0)

Download the latest zip for your browser from the repo's **Releases** page (you need access to the repo). `-chrome.zip` covers every Chromium browser; `-firefox.zip` (or a signed `.xpi`, if attached) covers Firefox & LibreWolf.

## Chromium: Chrome, Brave, Arc, Edge
1. Unzip `design-inspector-<version>-chrome.zip` into a folder you will keep (e.g. `~/Extensions/design-inspector`). Deleting the folder removes the extension.
2. Open the extensions page: `chrome://extensions` (Brave: `brave://extensions`, Edge: `edge://extensions`; Arc uses `chrome://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** & pick the unzipped folder.
5. Pin it from the puzzle-piece menu so the toolbar icon is visible.

Chromium shows a "developer mode extensions" notice on start-up. That is expected for unpacked installs.

## Firefox & LibreWolf
Firefox needs version 140 or newer.

- **Signed `.xpi` attached to the release:** open it in Firefox (drag it into a window, or *about:addons → ⚙ → Install Add-on From File*). Permanent, auto-checked by Firefox.
- **LibreWolf / Firefox Developer Edition / Nightly, unsigned zip:** in `about:config` set `xpinstall.signatures.required` to `false`, then *about:addons → ⚙ → Install Add-on From File* & pick the zip. Permanent.
- **Regular Firefox, unsigned zip:** *about:debugging#/runtime/this-firefox → Load Temporary Add-on…* & pick the zip. Removed when Firefox restarts, so use this only to try it out.

## Open it
- Shortcut: **Alt+Shift+D** (Mac: **⌥⇧D**), or click the toolbar icon.
- Inside the panel: `I` box · `M` measure · `T` type · `C` colour · `L` layout · `V` visual edit · `Shift+C` copy CSS · `X` spec sheet · `B` breakpoints · `Shift+A` assets · `P` add to moodboard · `Shift+P` screenshot · `H` handoff tab · `E` tokens · `S` summary · `A` audit · `D` stack · `R` rescan · `F` colour format · `G` grid · `⌘K`/`Ctrl+K` commands · `Esc` exit. Hold `Alt` while inspecting for redline distances.

## Shortcut does nothing?
Another extension may own the same keys (html.to.design does).
- Chromium: open `chrome://extensions/shortcuts` (Brave/Edge use their own prefix) & set **Toggle the Design Inspector panel**.
- Firefox: *about:addons → ⚙ → Manage Extension Shortcuts*.

The panel's header shows the active shortcut, or "No shortcut" if none is set.

## Updating
- Chromium: unzip the new version over the same folder, then click the ↻ reload icon on the extension's card.
- Firefox signed `.xpi`: install the new file; settings are kept.
- Firefox temporary: load the new zip again after each restart.

## Figma plugin (Push to Figma)
1. Download `design-inspector-figma-plugin.zip` from the same release & unzip it.
2. In the Figma desktop app: *Plugins → Development → Import plugin from manifest…* & pick `manifest.json`.
3. In the extension's Tokens tab, export **Figma variables (plugin)**, then run the plugin in a Figma file & choose that JSON. Running it again updates the same variables. The plugin has no network access & needs no keys.

## Feedback
Use **Feedback** in the panel header. It opens a short form (version is filled in for you). Please send it after about 2 weeks of use. Bugs: open an issue with the *Bug report* form.

## Privacy & permissions
`activeTab`, `scripting`, `storage` (+ `sidePanel` on Chromium). The extension only reads a page after you open it on that tab, sends nothing anywhere & has no backend.
