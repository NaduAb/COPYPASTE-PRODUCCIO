// Marca la resolución (dpi) en PNG y JPG, para que al abrirlos (Photoshop, Word, la impresora)
// salgan con su medida de impresión real y no a 72/96 dpi.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** PNG: agrega (o reemplaza) el bloque pHYs con la resolución. */
export function pngWithDpi(png: Uint8Array, dpi: number): Uint8Array {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 33 || sig.some((b, i) => png[i] !== b)) return png;
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  // Se sacan los pHYs que ya hubiera.
  const parts: Uint8Array[] = [png.subarray(0, 8)];
  let off = 8;
  let ihdrEnd = 0;
  while (off + 12 <= png.length) {
    const len = dv.getUint32(off);
    const type = String.fromCharCode(png[off + 4], png[off + 5], png[off + 6], png[off + 7]);
    const end = off + 12 + len;
    if (type !== 'pHYs') parts.push(png.subarray(off, end));
    if (type === 'IHDR') ihdrEnd = parts.length;
    off = end;
  }
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const cv = new DataView(chunk.buffer);
  cv.setUint32(0, 9);
  chunk.set([112, 72, 89, 115], 4); // "pHYs"
  cv.setUint32(8, ppm);
  cv.setUint32(12, ppm);
  chunk[16] = 1; // unidad: metro
  cv.setUint32(17, crc32(chunk.subarray(4, 17)));
  parts.splice(ihdrEnd, 0, chunk);
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) out.set(p, o), (o += p.length);
  return out;
}

/** JPG: escribe la resolución en el encabezado JFIF (si lo tiene). */
export function jpgWithDpi(jpg: Uint8Array, dpi: number): Uint8Array {
  // FF D8 FF E0 len(2) "JFIF\0" ver(2) units(1) Xdens(2) Ydens(2)
  if (jpg[0] !== 0xff || jpg[1] !== 0xd8 || jpg[2] !== 0xff || jpg[3] !== 0xe0) return jpg;
  if (String.fromCharCode(jpg[6], jpg[7], jpg[8], jpg[9]) !== 'JFIF') return jpg;
  const out = jpg.slice();
  out[13] = 1; // dpi
  out[14] = dpi >> 8;
  out[15] = dpi & 0xff;
  out[16] = dpi >> 8;
  out[17] = dpi & 0xff;
  return out;
}
