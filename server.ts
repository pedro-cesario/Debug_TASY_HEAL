import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApiRouter } from './backend/api/routes.js';
import { seedInitialHmlDataIfEmpty } from './backend/api/seedHmlData.js';
import { attachLiveTraceWebSocket } from './backend/api/wsServer.js';
import { env } from './backend/config/env.js';
import { initOraclePool } from './backend/config/oraclePool.js';
import { handleTransparentTasyProxy, probeTasyAppServer } from './backend/proxy/tasyProxyServer.js';
import { getDb } from './backend/storage/sqlite.js';

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Inicializa SQLite local, probe Oracle/TasyAppServer e seed HML
  getDb();
  await initOraclePool();
  await probeTasyAppServer();
  await seedInitialHmlDataIfEmpty();

  // API REST e Proxy Transparente TasyAppServer
  app.use('/api', createApiRouter());
  app.use('/tasy-proxy', handleTransparentTasyProxy);

  const server = http.createServer(app);
  attachLiveTraceWebSocket(server);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(env.PORT, '0.0.0.0', () => {
    console.log(`Debug_TASY HEAL rodando em http://0.0.0.0:${env.PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Erro fatal ao iniciar Debug_TASY HEAL:', err);
  process.exit(1);
});
