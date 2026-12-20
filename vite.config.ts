import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { readFileSync } from 'node:fs';

/**
 * Serve /api/* in dev without the vercel CLI: route each request to the matching
 * handler in ./api via Vite's SSR module loader (TS on the fly + hot reload).
 * Handlers speak raw Node req/res, so no adapter is needed — the same code runs
 * here, under Vercel's Node runtime, and in scripts/apiCheck.ts.
 */
const apiDev = (): Plugin => ({
  name: 'pokeworld-api-dev',
  configureServer(server: ViteDevServer) {
    server.middlewares.use('/api', async (req, res) => {
      try {
        // connect strips the '/api' mount prefix from req.url
        const pathname = new URL(req.url ?? '/', 'http://x').pathname.replace(/\/+$/, '');
        if (!pathname || pathname.includes('..') || pathname.includes('_lib')) { res.statusCode = 404; return res.end(); }
        const mod = await server.ssrLoadModule(`/api${pathname}.ts`).catch(() => null);
        const handler = (mod as { default?: (rq: unknown, rs: unknown) => Promise<void> } | null)?.default;
        if (!handler) {
          res.statusCode = 404; res.setHeader('content-type', 'application/json');
          return res.end('{"error":"not_found"}');
        }
        await handler(req, res);
        if (!res.writableEnded) res.end();
      } catch (e) {
        server.ssrFixStacktrace(e as Error);
        console.error('[api-dev]', e);
        res.statusCode = 500; res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ error: 'internal' }));
      }
    });
  },
});

/**
 * The absolute origin for the social-card tags in index.html (%SITE_URL%): VITE_SITE_URL if set, else
 * Vercel's own production URL, else empty (relative paths — fine in dev and previews).
 */
const siteUrl = (): Plugin => ({
  name: 'pokeworld-site-url',
  transformIndexHtml(html) {
    const explicit = process.env.VITE_SITE_URL?.replace(/\/+$/, '');
    const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const origin = explicit || (vercel ? `https://${vercel}` : '');
    return html.replaceAll('%SITE_URL%', origin);
  },
});

/** Dev only: drop the Google tag block from index.html so local playtests never reach the analytics property. */
const googleTag = (): Plugin => ({
  name: 'pokeworld-google-tag-dev',
  apply: 'serve',
  transformIndexHtml(html) {
    return html.replace(/[ \t]*<!-- Google tag[\s\S]*?<!-- \/Google tag -->\n?/, '');
  },
});

export default defineConfig(({ mode }) => {
  // let .env.local supply SESSION_SECRET / BLOB_READ_WRITE_TOKEN to the dev API
  const env = loadEnv(mode, process.cwd(), '');
  // the wordmark's "Beta x.y.z" tag reads package.json's version at build time (__APP_VERSION__, see src/vite-env.d.ts)
  const pkg = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')) as { version: string };
  for (const k of ['SESSION_SECRET', 'BLOB_READ_WRITE_TOKEN', 'DATA_DIR', 'VITE_GOOGLE_CLIENT_ID']) {
    if (env[k] && !process.env[k]) process.env[k] = env[k];
  }
  return {
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    plugins: [react(), apiDev(), siteUrl(), googleTag()],
    resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
    server: { port: 5173, host: true },
    build: {
      target: 'es2020',
      sourcemap: false,
      chunkSizeWarningLimit: 1500,
      rollupOptions: {
        output: {
          manualChunks: {
            three: ['three'],
            r3f: ['@react-three/fiber', '@react-three/drei'],
            react: ['react', 'react-dom'],
          },
        },
      },
    },
  };
});
