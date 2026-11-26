import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { LiveTraceMessage } from '../../src/shared/types.js';
import { getCaptureById, getCaptureHttpEvents, getCaptureSqlEvents } from '../storage/sqlite.js';

interface SubscribedClient {
  ws: WebSocket;
  captureId: string | null;
}

const clients = new Set<SubscribedClient>();
let wss: WebSocketServer | null = null;

export function attachLiveTraceWebSocket(server: HttpServer): void {
  if (wss) {
    return;
  }

  wss = new WebSocketServer({ server, path: '/ws/live-trace' });

  wss.on('connection', (ws, req) => {
    const reqUrl = new URL(req.url || '/ws/live-trace', 'http://localhost');
    const captureId = reqUrl.searchParams.get('captureId');
    const client: SubscribedClient = { ws, captureId };
    clients.add(client);

    if (captureId) {
      const session = getCaptureById(captureId);
      const httpEvents = getCaptureHttpEvents(captureId);
      const sqlEvents = getCaptureSqlEvents(captureId);
      const syncMsg: LiveTraceMessage = {
        type: 'INIT_SYNC',
        captureId,
        timestamp: new Date().toISOString(),
        payload: { session, httpEvents, sqlEvents },
      };
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(syncMsg));
      }
    }

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(String(raw)) as { action?: string; captureId?: string };
        if (parsed.action === 'subscribe' && parsed.captureId) {
          client.captureId = parsed.captureId;
          const session = getCaptureById(parsed.captureId);
          const httpEvents = getCaptureHttpEvents(parsed.captureId);
          const sqlEvents = getCaptureSqlEvents(parsed.captureId);
          const syncMsg: LiveTraceMessage = {
            type: 'INIT_SYNC',
            captureId: parsed.captureId,
            timestamp: new Date().toISOString(),
            payload: { session, httpEvents, sqlEvents },
          };
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(syncMsg));
          }
        }
      } catch {
        // Ignore malformed client messages
      }
    });

    ws.on('close', () => {
      clients.delete(client);
    });
  });
}

export function broadcastLiveTrace(msg: LiveTraceMessage): void {
  const encoded = JSON.stringify(msg);
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) {
      continue;
    }
    if (!client.captureId || client.captureId === msg.captureId) {
      client.ws.send(encoded);
    }
  }
}
