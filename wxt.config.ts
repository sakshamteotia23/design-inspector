import { defineConfig } from 'wxt';

// One codebase, MV3 for both Chromium & Firefox.
export default defineConfig({
  manifestVersion: 3,
  manifest: ({ browser }) => ({
    name: 'Design Inspector',
    description: 'Keyboard-first design inspector: spacing, type, colour, tokens & stack detection.',
    // Minimal permissions (see CLAUDE.md). `sidePanel` is Chromium-only; Firefox uses sidebar_action.
    permissions: ['activeTab', 'scripting', 'storage', ...(browser === 'firefox' ? [] : ['sidePanel'])],
    action: { default_title: 'Design Inspector (Alt+Shift+D)' },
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
              id: 'design-inspector@local',
              strict_min_version: '140.0', // ESR 140; covers MAIN-world scripting & data_collection_permissions
              data_collection_permissions: { required: ['none'] },
            },
          },
        }
      : {}),
  }),
});
