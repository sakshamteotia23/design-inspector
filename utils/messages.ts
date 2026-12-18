// Message contract between background, content script & side panel.
import type { PageSnapshot } from '@/core/detect';
import type { TypeInfo } from '@/core/typography';
import type { BoxInfo, Segment } from '@/core/box';
import type { ColorInfo } from '@/core/contrast';
import type { RawStyles } from '@/core/tokens';
import type { LayoutInfo } from '@/core/layout';
import type { HighlightQuery } from '@/core/audit';
import type { GridSpec } from '@/core/grid';
import type { RawSpec } from '@/core/spec';
import type { EditProp } from '@/core/edit';
import type { BpReport } from '@/core/breakpoints';
import type { EditState } from '@/utils/edit';
export type { EditState } from '@/utils/edit';

export type InspectMode = 'box' | 'measure' | 'type' | 'color' | 'layout' | 'edit';

/** Copyable code for the picked element. */
export interface Code { css: string; tailwind: string; svg?: string }

export interface MeasureInfo { a: string; b: string; segments: Segment[] }

/** What the user pinned on the page, by mode. */
export type Pick =
  | { kind: 'box'; info: BoxInfo; code: Code }
  | { kind: 'measure'; info: MeasureInfo }
  | { kind: 'type'; info: TypeInfo; code: Code }
  | { kind: 'color'; info: ColorInfo; code: Code }
  | { kind: 'layout'; info: LayoutInfo; code: Code }
  | { kind: 'edit'; info: EditState };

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
  | { type: 'content:styles' }
  // Audit: highlight matching elements on the page (null clears).
  | { type: 'audit:highlight'; windowId: number; query: HighlightQuery | null }
  | { type: 'content:highlight'; query: HighlightQuery | null }
  // Grid overlay: panel -> background -> content; content -> panel when G or Esc changes it on the page.
  | { type: 'grid:set'; windowId: number; grid: GridSpec | null }
  | { type: 'content:grid'; grid: GridSpec | null }
  | { type: 'grid:changed'; grid: GridSpec | null }
  // Command palette on the page: asks the panel for its commands (answer: Command[]) & to run one.
  | { type: 'palette:list' }
  | { type: 'palette:run'; id: string }
  // Generic: panel -> background -> active tab (injects the content script first). Answers with the content's reply.
  | { type: 'tab:send'; windowId: number; msg: Msg }
  // Spec sheet: content answers RawSpec | null for the pinned/last picked element; X on the page pushes one.
  | { type: 'content:spec' }
  | { type: 'spec:ready'; spec: RawSpec }
  // Visual edit: content answers EditState; pushes edit:changed after edits made from the page.
  | { type: 'content:edit'; op: 'state' | 'reset' | 'reset-all' }
  | { type: 'content:edit'; op: 'set'; prop: EditProp; value: string }
  | { type: 'content:edit'; op: 'text'; text: string }
  | { type: 'edit:changed'; state: EditState }
  // Assets: list (Asset[]) & fetch one from the page's context when the panel can't.
  | { type: 'content:assets' }
  | { type: 'content:fetch'; url: string }
  // Font sources & licences: content answers { fonts: RawFont[]; env: FontEnv }.
  | { type: 'content:fonts' }
  // Breakpoint preview: open with widths (null closes); content -> panel with the report & when closed.
  | { type: 'content:breakpoints'; widths: number[] | null }
  | { type: 'breakpoints:report'; report: BpReport | null; error?: string }
  | { type: 'breakpoints:closed' }
  // Screenshots: the panel captures the visible tab; the content script scrolls, hides overlays & sets mattes.
  | { type: 'content:shot'; op: 'begin'; kind: ShotKind }
  | { type: 'content:shot'; op: 'scroll'; y: number; index: number; kind: ShotKind }
  | { type: 'content:shot'; op: 'matte'; color: 'white' | 'black' | null }
  | { type: 'content:shot'; op: 'end' }
  // Moodboard: details of the pinned element (BoardInfo | null); P / Shift+P on the page ask the panel to act.
  | { type: 'content:board-info' }
  | { type: 'page:board-add' }
  | { type: 'page:shot' };

export type ShotKind = 'element' | 'page' | 'viewport';
/** What the moodboard keeps about a pinned element, besides its picture. */
export interface BoardInfo {
  url: string;
  title: string;
  label: string;
  selector: string;
  width: number;
  height: number;
  colors: string[];
  font: string;
  css: string;
}

export type StylesResult = { ok: true; raw: RawStyles } | { ok: false; error: string };
