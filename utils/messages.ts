// Message contract between background, content script & side panel.
import type { PageSnapshot } from '@/core/detect';
import type { TypeInfo } from '@/core/typography';

export type InspectMode = 'type';

/** What the collector must look up; derived from the rules by `requirements()`. */
export interface CollectRequest {
  metaNames: string[];
  selectors: string[];
  cssVars: string[];
  globals: string[];
}

export type ScanResult =
  | { ok: true; url: string; snapshot: PageSnapshot }
  | { ok: false; error: string };

export type Msg =
  | { type: 'panel:toggle'; windowId: number }
  | { type: 'stack:scan'; windowId: number; req: CollectRequest }
  | { type: 'content:ping' }
  | { type: 'content:status'; ok: true; url: string; title: string }
  | { type: 'content:collect'; req: CollectRequest; globals: string[] }
  // Inspector: panel -> background -> content to start/stop; content -> panel with results.
  | { type: 'inspect:start'; windowId: number; mode: InspectMode }
  | { type: 'inspect:stop'; windowId: number }
  | { type: 'content:inspect'; mode: InspectMode | null }
  | { type: 'inspect:picked'; info: TypeInfo }
  | { type: 'inspect:stopped' };
