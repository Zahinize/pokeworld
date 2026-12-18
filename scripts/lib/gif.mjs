/** A GIF89a writer for the clip scripts (partsRig.mjs, pmdClip.mjs): RGBA frames (W*H*4, alpha 0 = transparent) in,
 *  one global palette (up to 255 colours + the transparent index 0), disposal 2, a NETSCAPE loop. `delays` is the
 *  per-frame delay in centiseconds, one number for all or an array. Own LZW; no dependency. */
export function encodeGif(W, H, frames, delays) {
  const colors = new Map([[-1, 0]]);
  const indexed = frames.map((img) => { const idx = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) { if (!img[i * 4 + 3]) continue; const key = (img[i * 4] << 16) | (img[i * 4 + 1] << 8) | img[i * 4 + 2]; let k = colors.get(key); if (k === undefined) { k = colors.size; colors.set(key, k); } idx[i] = k; } return idx; });
  if (colors.size > 256) throw new Error(`${colors.size} colours`);
  let exp = 1; while ((1 << (exp + 1)) < colors.size) exp++;
  const tableN = 1 << (exp + 1), minCode = Math.max(2, exp + 1);
  const bytes = []; const u16 = (v) => bytes.push(v & 255, (v >> 8) & 255);
  bytes.push(...Buffer.from('GIF89a', 'latin1')); u16(W); u16(H); bytes.push(0x80 | (7 << 4) | exp, 0, 0);
  const table = new Array(tableN * 3).fill(0);
  for (const [key, k] of colors) if (key >= 0) { table[k * 3] = key >> 16; table[k * 3 + 1] = (key >> 8) & 255; table[k * 3 + 2] = key & 255; }
  bytes.push(...table);
  bytes.push(0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0', 'latin1'), 0x03, 0x01, 0, 0, 0);
  const lzw = (pixels) => {
    const clear = 1 << minCode, eoi = clear + 1;
    let size = minCode + 1, next = eoi + 1, dict = new Map(), acc = 0, nbits = 0;
    const out = [];
    const emit = (code) => { acc |= code << nbits; nbits += size; while (nbits >= 8) { out.push(acc & 255); acc >>>= 8; nbits -= 8; } };
    emit(clear);
    let prefix = pixels[0];
    for (let i = 1; i < pixels.length; i++) {
      const k = pixels[i], key = (prefix << 8) | k, hit = dict.get(key);
      if (hit !== undefined) { prefix = hit; continue; }
      emit(prefix);
      if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
      else { emit(clear); dict = new Map(); next = eoi + 1; size = minCode + 1; }
      prefix = k;
    }
    emit(prefix); emit(eoi);
    if (nbits > 0) out.push(acc & 255);
    return out;
  };
  indexed.forEach((f, n) => {
    bytes.push(0x21, 0xf9, 0x04, (2 << 2) | 1); u16(Array.isArray(delays) ? delays[n] : delays); bytes.push(0, 0);
    bytes.push(0x2c); u16(0); u16(0); u16(W); u16(H); bytes.push(0);
    bytes.push(minCode);
    const data = lzw(f);
    for (let i = 0; i < data.length; i += 255) { const part = data.slice(i, i + 255); bytes.push(part.length, ...part); }
    bytes.push(0);
  });
  bytes.push(0x3b);
  return { buf: Buffer.from(bytes), colours: colors.size - 1 };
}
