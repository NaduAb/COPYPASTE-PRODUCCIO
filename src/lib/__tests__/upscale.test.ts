import { describe, expect, it } from 'vitest';
import { crc32, jpgWithDpi, pngWithDpi } from '../upscale/dpi';
import { bleedTransparent, hasAlpha, placeTile, printSizeCm, tileGrid, toPlanar } from '../upscale/tiles';

describe('upscale: pedazos', () => {
  it('los pedazos cubren toda la imagen sin pisarse', () => {
    const W = 300, H = 170;
    const tiles = tileGrid(W, H, 128, 16);
    const seen = new Uint8Array(W * H);
    for (const t of tiles) {
      for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) seen[y * W + x]++;
      // El borde extra queda dentro de la imagen y contiene la parte útil.
      expect(t.px).toBeGreaterThanOrEqual(0);
      expect(t.px + t.pw).toBeLessThanOrEqual(W);
      expect(t.px).toBeLessThanOrEqual(t.x);
      expect(t.px + t.pw).toBeGreaterThanOrEqual(t.x + t.w);
    }
    expect(seen.every((v) => v === 1)).toBe(true);
  });

  it('un "modelo" que agranda x4 por vecino más cercano reconstruye la imagen exacta', () => {
    const W = 37, H = 23;
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) rgba.set([(i * 7) % 256, (i * 13) % 256, (i * 29) % 256, 255], i * 4);
    for (const scale of [4, 2] as const) {
      const out = new Uint8ClampedArray(W * scale * H * scale * 4);
      for (const t of tileGrid(W, H, 16, 4)) {
        const p = toPlanar(rgba, W, t);
        const n = t.pw * t.ph, MW = t.pw * 4, MH = t.ph * 4;
        const m = new Float32Array(3 * MW * MH);
        for (let c = 0; c < 3; c++)
          for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) m[c * MW * MH + y * MW + x] = p[c * n + (y >> 2) * t.pw + (x >> 2)];
        placeTile(out, W * scale, m, t, scale);
      }
      for (let y = 0; y < H * scale; y += 3)
        for (let x = 0; x < W * scale; x += 5) {
          const s = (Math.floor(y / scale) * W + Math.floor(x / scale)) * 4;
          const d = (y * W * scale + x) * 4;
          expect([out[d], out[d + 1], out[d + 2], out[d + 3]]).toEqual([rgba[s], rgba[s + 1], rgba[s + 2], 255]);
        }
    }
  });
});

describe('upscale: transparencia', () => {
  it('rellena el color de lo transparente con el de los vecinos', () => {
    const W = 10, H = 1;
    const rgba = new Uint8ClampedArray(W * H * 4); // todo transparente y negro
    rgba.set([200, 40, 10, 255], 0); // un solo píxel rojo visible
    expect(hasAlpha(rgba)).toBe(true);
    bleedTransparent(rgba, W, H, 3);
    expect([rgba[4], rgba[5], rgba[6]]).toEqual([200, 40, 10]);
    expect([rgba[12], rgba[13], rgba[14]]).toEqual([200, 40, 10]);
    // Lo que queda lejos toma el promedio (también rojo); nunca queda negro.
    expect([rgba[36], rgba[37], rgba[38]]).toEqual([200, 40, 10]);
    expect(rgba[39]).toBe(0); // el alfa no se toca
  });
  it('una imagen opaca no cambia', () => {
    const rgba = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]);
    expect(hasAlpha(rgba)).toBe(false);
    bleedTransparent(rgba, 2, 1);
    expect([...rgba]).toEqual([1, 2, 3, 255, 4, 5, 6, 255]);
  });
});

describe('upscale: medida y dpi', () => {
  it('a 300 dpi, 1181 px son 10 cm', () => {
    expect(printSizeCm(1181)).toBeCloseTo(10, 1);
  });

  it('crc32 conocido', () => {
    expect(crc32(new TextEncoder().encode('IEND'))).toBe(0xae426082);
  });

  it('PNG: agrega pHYs con 300 dpi después del IHDR', () => {
    // PNG mínimo: firma + IHDR + IEND (los CRC no importan para esta prueba, salvo el nuevo).
    const chunk = (type: string, data: number[]) => {
      const b = new Uint8Array(12 + data.length);
      new DataView(b.buffer).setUint32(0, data.length);
      b.set([...type].map((c) => c.charCodeAt(0)), 4);
      b.set(data, 8);
      return [...b];
    };
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', new Array(13).fill(0)), ...chunk('IEND', [])]);
    const out = pngWithDpi(png, 300);
    expect(out.length).toBe(png.length + 21);
    const at = 8 + 25; // después del IHDR
    expect(String.fromCharCode(...out.subarray(at + 4, at + 8))).toBe('pHYs');
    const dv = new DataView(out.buffer);
    expect(dv.getUint32(at + 8)).toBe(11811); // 300 dpi en píxeles por metro
    expect(out[at + 16]).toBe(1);
    expect(dv.getUint32(at + 17)).toBe(crc32(out.subarray(at + 4, at + 17)));
    // Si se vuelve a marcar, no se duplica.
    expect(pngWithDpi(out, 300).length).toBe(out.length);
  });

  it('JPG: escribe 300 dpi en el JFIF', () => {
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
    const out = jpgWithDpi(jpg, 300);
    expect([...out.subarray(13, 18)]).toEqual([1, 1, 44, 1, 44]);
  });
});

describe('upscale: pasada de transparencia', () => {
  it('con soloAlfa escribe el gris del modelo en el alfa y no toca el color', () => {
    const t = tileGrid(2, 1, 8, 0)[0];
    const out = new Uint8ClampedArray(8 * 4 * 4).fill(7); // 8×4 píxeles (x4)
    const m = new Float32Array(3 * 8 * 4).fill(0.5);
    placeTile(out, 8, m, t, 4, true);
    expect([out[0], out[1], out[2], out[3]]).toEqual([7, 7, 7, 128]);
  });
});
