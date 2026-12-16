// Message contract between background, content script & side panel.
export type Msg =
  | { type: 'panel:toggle'; windowId: number }
  | { type: 'panel:activate'; windowId: number }
  | { type: 'content:ping' }
  | { type: 'content:status'; ok: true; url: string; title: string };
