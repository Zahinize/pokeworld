/** Decodes and bakes sprite GIFs off the main thread (see spriteBake.ts). One message in, one sheet out. */
import { bakeIndexed, type BakedSheet } from './spriteBake';

export interface BakeRequest { id: number; buf: ArrayBuffer }
export type BakeResponse = { id: number; sheet: BakedSheet } | { id: number; error: string };

self.onmessage = (ev: MessageEvent<BakeRequest>) => {
  const { id, buf } = ev.data;
  try {
    const sheet = bakeIndexed(buf);
    (self as unknown as Worker).postMessage({ id, sheet } satisfies BakeResponse, [sheet.index.buffer, sheet.lut.buffer]);
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, error: String((e as Error)?.message ?? e) } satisfies BakeResponse);
  }
};
