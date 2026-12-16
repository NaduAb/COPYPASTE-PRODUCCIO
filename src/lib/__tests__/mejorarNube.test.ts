import { afterEach, describe, expect, it, vi } from 'vitest';
import { inicioDeMes, manejarMejorar, validarPedido, type Generar } from '../../server/mejorar';

const env = { supabaseUrl: 'https://sb.test', supabaseKey: 'anon', limiteMensual: 3 };
const pedidoOk = { carpeta: '20261216-abc', archivo: 'original.png', w: 100, h: 80, scale: 4, intensidad: 'medium' };

/** Supabase simulado: sesión, tabla ia_uso y Storage. */
function fakeSupabase(opts: { sesion?: boolean; usadas?: number; original?: boolean } = {}) {
  const subidos: { path: string; type: string | null; size: number }[] = [];
  const usos: unknown[] = [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const auth = new Headers(init.headers).get('authorization');
    if (auth !== 'Bearer tok') return new Response('{}', { status: 401 });
    if (u.pathname === '/auth/v1/user') return opts.sesion === false ? new Response('{}', { status: 401 }) : Response.json({ email: 'a@b.c' });
    if (u.pathname === '/rest/v1/ia_uso' && (init.method ?? 'GET') === 'GET') return Response.json(Array.from({ length: opts.usadas ?? 0 }, (_, i) => ({ id: i })));
    if (u.pathname === '/rest/v1/ia_uso' && init.method === 'POST') {
      usos.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 201 });
    }
    if (u.pathname.startsWith('/storage/v1/object/mejorar/') && (init.method ?? 'GET') === 'GET') {
      return opts.original === false ? new Response('{}', { status: 400 }) : new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } });
    }
    if (u.pathname.startsWith('/storage/v1/object/mejorar/') && init.method === 'POST') {
      subidos.push({ path: u.pathname.slice('/storage/v1/object/mejorar/'.length), type: new Headers(init.headers).get('content-type'), size: (init.body as Uint8Array).length });
      return Response.json({ Key: 'x' });
    }
    return new Response('no', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { subidos, usos, fetchMock };
}

const req = (body: unknown, token = 'tok') =>
  new Request('http://x/api/mejorar', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

afterEach(() => vi.unstubAllGlobals());

describe('mejorar en la nube: servidor', () => {
  it('sin sesión no llama a Topaz', async () => {
    fakeSupabase({ sesion: false });
    const generar = vi.fn<Generar>();
    const r = await manejarMejorar(req(pedidoOk), env, generar);
    expect(r.status).toBe(401);
    expect(generar).not.toHaveBeenCalled();
    const r2 = await manejarMejorar(new Request('http://x', { method: 'POST', body: '{}' }), env, generar);
    expect(r2.status).toBe(401);
  });

  it('valida el pedido (carpeta, archivo, aumento y tamaño máximo)', () => {
    expect(validarPedido(pedidoOk)).toEqual(pedidoOk);
    expect(validarPedido({ ...pedidoOk, carpeta: '../otra' })).toMatch(/Carpeta/);
    expect(validarPedido({ ...pedidoOk, archivo: 'resultado.png' })).toMatch(/Archivo/);
    expect(validarPedido({ ...pedidoOk, scale: 3 })).toMatch(/Aumento/);
    expect(validarPedido({ ...pedidoOk, w: 2000, h: 2000 })).toMatch(/megapíxeles/);
  });

  it('respeta el tope del mes', async () => {
    fakeSupabase({ usadas: 3 });
    const generar = vi.fn<Generar>();
    const r = await manejarMejorar(req(pedidoOk), env, generar);
    expect(r.status).toBe(429);
    expect(generar).not.toHaveBeenCalled();
  });

  it('circuito completo: baja la original, pide el tamaño x4, guarda el resultado y anota el uso', async () => {
    const sb = fakeSupabase({ usadas: 1 });
    const generar = vi.fn<Generar>(async () => ({ bytes: new Uint8Array(10), mediaType: 'image/jpeg', avisos: [] }));
    const r = await manejarMejorar(req(pedidoOk), env, generar);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({ resultado: '20261216-abc/resultado.jpg', mediaType: 'image/jpeg', usadas: 2, limite: 3 });
    expect(generar).toHaveBeenCalledWith(expect.objectContaining({ ancho: 400, alto: 320, intensidad: 'medium', mediaType: 'image/png' }));
    expect(sb.subidos).toEqual([{ path: '20261216-abc/resultado.jpg', type: 'image/jpeg', size: 10 }]);
    expect(sb.usos).toEqual([expect.objectContaining({ modelo: 'topaz/wonder-3.5', email: 'a@b.c', megapixeles: 0.13 })]);
  });

  it('sin saldo en el Gateway avisa claro', async () => {
    fakeSupabase();
    const generar = vi.fn<Generar>(async () => {
      throw new Error('Insufficient credits (402)');
    });
    const r = await manejarMejorar(req(pedidoOk), env, generar);
    expect(r.status).toBe(402);
    expect((await r.json()).error).toMatch(/saldo/);
  });

  it('si no está la original, no gasta', async () => {
    fakeSupabase({ original: false });
    const generar = vi.fn<Generar>();
    const r = await manejarMejorar(req(pedidoOk), env, generar);
    expect(r.status).toBe(404);
    expect(generar).not.toHaveBeenCalled();
  });

  it('inicio de mes en UTC', () => {
    expect(inicioDeMes(new Date('2026-12-16T15:00:00Z'))).toBe('2026-12-01T00:00:00.000Z');
  });
});
