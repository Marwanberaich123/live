import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { handleAvatarProxy } from './server/avatarProxy.js';
import { TikTokLiveManager } from './server/tiktokManager.js';
import type { ServerWsMessage } from './src/types/events.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction =
  process.env.NODE_ENV === 'production' ||
  process.argv.includes('--prod');

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const broadcast = (message: ServerWsMessage) => {
    const serialized = JSON.stringify(message);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  const tikTokManager = new TikTokLiveManager(broadcast);

  wss.on('connection', (socket) => {
    socket.send(
      JSON.stringify({
        type: 'STATUS',
        payload: tikTokManager.getStatus(),
      } satisfies ServerWsMessage)
    );
  });

  app.get('/api/status', (_req, res) => {
    res.json(tikTokManager.getStatus());
  });

  app.post('/api/connect', async (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    if (!username.trim()) {
      res.status(400).json({ error: 'يرجى إدخال اسم حساب TikTok أولاً.' });
      return;
    }

    try {
      const status = await tikTokManager.connect(username);
      res.json(status);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'فشل الاتصال بالبث المباشر';
      res.status(400).json({ error: message, status: tikTokManager.getStatus() });
    }
  });

  app.post('/api/disconnect', async (_req, res) => {
    const status = await tikTokManager.disconnect();
    res.json(status);
  });

  app.get('/api/avatar-proxy', handleAvatarProxy);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TikTok LIVE 3D Printer server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
