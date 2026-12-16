import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * En `npm run dev`, atiende /api/mejorar igual que la función de Vercel, para probar en la compu.
 * Usa las variables de .env.local (VITE_SUPABASE_*, AI_GATEWAY_API_KEY).
 * Con IA_FALSA=1 no llama a Topaz: devuelve la misma imagen (para probar el circuito sin gastar).
 */
function apiLocal(): Plugin {
  return {
    name: 'api-local',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/mejorar', async (req, res) => {
        try {
          const env = loadEnv(server.config.mode, process.cwd(), '');
          for (const [k, v] of Object.entries(env)) if (process.env[k] === undefined) process.env[k] = v;
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const request = new Request(`http://localhost${req.originalUrl ?? '/api/mejorar'}`, {
            method: req.method,
            headers: req.headers as Record<string, string>,
            body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
          });
          let response: Response;
          if (process.env.IA_FALSA === '1') {
            const { manejarMejorar } = await server.ssrLoadModule('/src/server/mejorar.ts');
            response = await manejarMejorar(
              request,
              { supabaseUrl: process.env.VITE_SUPABASE_URL ?? '', supabaseKey: process.env.VITE_SUPABASE_KEY ?? '', limiteMensual: Number(process.env.IA_LIMITE_MENSUAL) || 100 },
              async ({ imagen, mediaType }: { imagen: Uint8Array; mediaType: string }) => ({ bytes: imagen, mediaType, avisos: ['IA falsa: se devolvió la misma imagen'] }),
            );
          } else {
            const mod = await server.ssrLoadModule('/api/mejorar.ts');
            response = await mod.POST(request);
          }
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (e) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), apiLocal()],
  // El motor de IA (upscale) trae sus propios .wasm: Vite no lo tiene que pre-empaquetar.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
} as any);
