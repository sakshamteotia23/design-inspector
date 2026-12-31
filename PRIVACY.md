# Privacy policy

_Last updated: 2026-12-31_

**Design Inspector collects no data.** There is no account, backend, analytics, telemetry or advertising. Nothing you inspect is sent to the developer or to any third party.

## What it reads
When you open the extension on a tab, it reads that page's styles, text, markup, image addresses & visible JavaScript library names to show you the results. It cannot read a tab you have not opened it on.

## What it stores, on your device only
Kept in the browser's local extension storage; never synced by the extension:
- Copy format, grid settings & dismissed audit issues (with the site they belong to)
- A design system you import
- Moodboard items you add: a picture, page address & title, colours, font, CSS & your note

Remove items in the panel, or uninstall the extension to delete everything.

## Network requests
- **Assets:** finding or downloading assets requests those image files from the servers the page already uses, with the cookies your browser holds for them.
- **Breakpoint preview:** loads the current page again in frames at other widths.
- **Links:** *Feedback* & licence links open a website only when you click them. *Feedback* opens a GitHub form with the extension version & browser type filled in; it never includes the page address.

These requests go to the site itself or to the link you clicked, not to the developer.

## Permissions
| Permission | Why |
|---|---|
| `activeTab` | Read & draw the overlay on the current tab, only after you open the extension there |
| `scripting` | Inject the inspector into that tab & check which design libraries it uses |
| `storage` | Keep the settings & moodboard listed above |
| `sidePanel` (Chromium only) | Show the panel beside the page |

## Contact
Questions: [open an issue](https://github.com/sakshamteotia23/design-inspector/issues).
