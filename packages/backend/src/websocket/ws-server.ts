/**
 * WebSocket server for real-time Bonsai state push.
 * Requirements: 4.3
 */
import { WebSocketServer, WebSocket } from 'ws';
import { Server } from 'http';

interface SubscribeMessage {
  type: 'subscribe';
  bonsaiId: string;
}

/**
 * Subscription registry: bonsaiId → Set of connected WebSocket clients
 * Exported so Growth_Engine can call broadcast().
 */
export const subscriptions = new Map<string, Set<WebSocket>>();

/**
 * Creates and attaches a WebSocketServer to the given HTTP server.
 * Clients subscribe by sending: { type: 'subscribe', bonsaiId: '<id>' }
 */
export function createWsServer(httpServer: Server): WebSocketServer {
  const wss = new WebSocketServer({ server: httpServer });

  wss.on('connection', (ws: WebSocket) => {
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString()) as SubscribeMessage;
        if (msg.type === 'subscribe' && msg.bonsaiId) {
          if (!subscriptions.has(msg.bonsaiId)) {
            subscriptions.set(msg.bonsaiId, new Set());
          }
          subscriptions.get(msg.bonsaiId)!.add(ws);
        }
      } catch {
        // ignore malformed messages
      }
    });

    ws.on('close', () => {
      // Remove this client from all subscription sets
      for (const clients of subscriptions.values()) {
        clients.delete(ws);
      }
    });
  });

  return wss;
}

/**
 * Broadcast a payload to all clients subscribed to the given bonsaiId.
 */
export function broadcast(bonsaiId: string, payload: unknown): void {
  const clients = subscriptions.get(bonsaiId);
  if (!clients || clients.size === 0) return;

  const data = JSON.stringify(payload);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}
