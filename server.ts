import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPostgresHealth, getPgPool } from './src/db/postgres.ts';
import { createServerApp } from './src/server/app.ts';
import { PostgresPackageLimitStore } from './src/server/pgStore.ts';
import { CalculationBatchService } from './src/server/calculationBatchService.ts';
import { validateCashfreeEnvConfig } from './src/server/cashfreePayoutV2Adapter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, 'dist');
const distIndexPath = path.join(distDir, 'index.html');

async function startServer(): Promise<void> {
  const pool = getPgPool();
  const store = pool ? new PostgresPackageLimitStore(pool) : null;
  const calculationBatchService = pool ? new CalculationBatchService(pool) : null;
  const app = createServerApp({
    store,
    calculationBatchService,
    pgPool: pool,
    getHealth: checkPostgresHealth,
  });
  const port = Number(process.env.PORT) || 3000;

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/healthz/db', async (_req, res) => {
    const result = await checkPostgresHealth();
    const httpStatus = result.status === 'error' ? 503 : 200;
    res.status(httpStatus).json(result);
  });

  const isDevMode =
    process.env.npm_lifecycle_event === 'dev' || process.env.NODE_ENV === 'development';

  if (!isDevMode && fs.existsSync(distIndexPath)) {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );

    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(distIndexPath);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      plugins: [
        {
          name: 'disable-vite-client-ws-when-hmr-off',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs')) {
              return code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled in middleware mode */'
                )
                .replace(
                  'else throw new SendBeforeConnectError("send was called before connect");',
                  'else return; /* HMR WebSocket disabled in middleware mode */'
                );
            }
            return null;
          },
        },
      ],
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.path.startsWith('/node_modules/.vite/deps/')) {
        const origSetHeader = res.setHeader.bind(res);
        res.setHeader = ((name: string, value: number | string | readonly string[]) => {
          if (name.toLowerCase() === 'cache-control') {
            return origSetHeader(name, 'no-cache');
          }
          return origSetHeader(name, value);
        }) as typeof res.setHeader;
      }
      next();
    });
    app.use(vite.middlewares);
  }

  const cfStatus = validateCashfreeEnvConfig();
  app.listen(port, '0.0.0.0', () => {
    console.log(
      `Server listening on http://0.0.0.0:${port} (postgres: ${store ? 'configured' : 'unconfigured'}, cashfreeV2: ${cfStatus.valid ? `${cfStatus.env}/${cfStatus.apiVersion}` : `unconfigured missing=[${cfStatus.missing.join(',')}]`})`
    );
    if (cfStatus.errors.length > 0) {
      console.warn(`Cashfree Payouts V2 config warning: ${cfStatus.errors.join(' ')}`);
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
