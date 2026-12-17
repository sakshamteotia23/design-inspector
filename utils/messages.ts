// Message contract between background, content script & side panel.
import type { PageSnapshot } from '@/core/detect';
import type { TypeInfo } from '@/core/typography';
import type { BoxInfo, Segment } from '@/core/box';
import type { ColorInfo } from '@/core/contrast';
import type { RawStyles } from '@/core/tokens';

export type InspectMode = 'box' | 'measure' | 'type' | 'color';

export interface MeasureInfo { a: string; b: string; segments: Segment[] }

/** What the user pinned on the page, by mode. */
export type Pick =
  | { kind: 'box'; info: BoxInfo }
  | { kind: 'measure'; info: MeasureInfo }
  | { kind: 'type'; info: TypeInfo }
  | { kind: 'color'; info: ColorInfo };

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
  | { type: 'inspect:picked'; pick: Pick }
  | { type: 'inspect:mode'; mode: InspectMode | null }
  // Token Extractor: panel -> background -> content; content answers with raw style usage.
  | { type: 'tokens:collect'; windowId: number }
  | { type: 'content:styles' };

export type StylesResult = { ok: true; raw: RawStyles } | { ok: false; error: string };
