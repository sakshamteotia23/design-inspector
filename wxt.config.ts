import { defineConfig } from 'wxt';
import pkg from './package.json';

// Release CI sets BUILD_REV for the self-distributed Firefox build: Mozilla needs a version unique across channels.
declare const process: { env: Record<string, string | undefined> }; // no @types/node needed for one variable
const rev = process.env.BUILD_REV;

// One codebase, MV3 for both Chromium & Firefox.
export default defineConfig({
  manifestVersion: 3,
  manifest: ({ browser }) => ({
    name: 'Design Inspector',
    description: 'Keyboard-first design inspector: spacing, type, colour, tokens & stack detection.',
    ...(rev ? { version: `${pkg.version}.${rev}` } : {}),
    // Minimal permissions (see CLAUDE.md). `sidePanel` is Chromium-only; Firefox uses sidebar_action.
    permissions: ['activeTab', 'scripting', 'storage', ...(browser === 'firefox' ? [] : ['sidePanel'])],
    action: { default_title: 'Design Inspector' },
    commands: {
      'toggle-panel': {
        suggested_key: { default: 'Alt+Shift+D' },
        description: 'Toggle the Design Inspector panel',
      },
    },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'design-inspector@sakshamteotia23.github.io', // permanent once on Mozilla Add-ons: never change
              strict_min_version: '140.0', // ESR 140; covers MAIN-world scripting & data_collection_permissions
              data_collection_permissions: { required: ['none'] },
            },
          },
        }
      : {}),
  }),
});
