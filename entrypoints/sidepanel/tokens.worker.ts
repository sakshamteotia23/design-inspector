// Token clustering runs here, off the panel's UI thread (CLAUDE.md: heavy work in a Web Worker).
import { extractTokens, type RawStyles } from '@/core/tokens';

self.onmessage = (e: MessageEvent<RawStyles>) => {
  self.postMessage(extractTokens(e.data));
};
