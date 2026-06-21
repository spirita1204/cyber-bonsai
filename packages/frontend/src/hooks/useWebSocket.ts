/**
 * useWebSocket — connects to the backend WebSocket server,
 * subscribes to a bonsai channel, and handles reconnection
 * with exponential backoff.
 *
 * Requirements: 4.3, 5.1
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { BonsaiState } from '../api/client';

const WS_BASE = (import.meta as { env?: { VITE_WS_URL?: string } }).env?.VITE_WS_URL ?? 'ws://localhost:3000';

const MIN_DELAY_MS = 1_000;
const MAX_DELAY_MS = 30_000;

export type WsMessage =
  | { type: 'state'; payload: BonsaiState }
  | { type: 'attack'; bonsaiId: string };

interface UseWebSocketResult {
  state: BonsaiState | null;
  isConnected: boolean;
  lastMessage: WsMessage | null;
}

export function useWebSocket(bonsaiId: string): UseWebSocketResult {
  const [bonsaiState, setBonsaiState] = useState<BonsaiState | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [lastMessage, setLastMessage] = useState<WsMessage | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const retryDelayRef = useRef(MIN_DELAY_MS);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const connect = useCallback(() => {
    if (!mountedRef.current) return;

    const ws = new WebSocket(WS_BASE);
    wsRef.current = ws;

    ws.addEventListener('open', () => {
      if (!mountedRef.current) { ws.close(); return; }
      retryDelayRef.current = MIN_DELAY_MS; // reset backoff on success
      setIsConnected(true);
      ws.send(JSON.stringify({ type: 'subscribe', bonsaiId }));
    });

    ws.addEventListener('message', (event) => {
      if (!mountedRef.current) return;
      try {
        const msg = JSON.parse(event.data as string) as Record<string, unknown>;
        if (msg.type === 'state' && msg.payload) {
          const payload = msg.payload as BonsaiState;
          setBonsaiState(payload);
          setLastMessage({ type: 'state', payload });
        } else if (msg.type === 'attack') {
          setLastMessage({ type: 'attack', bonsaiId: msg.bonsaiId as string });
        }
      } catch {
        // ignore malformed messages
      }
    });

    ws.addEventListener('close', () => {
      if (!mountedRef.current) return;
      setIsConnected(false);
      // Exponential backoff reconnect
      const delay = retryDelayRef.current;
      retryDelayRef.current = Math.min(delay * 2, MAX_DELAY_MS);
      reconnectTimerRef.current = setTimeout(connect, delay);
    });

    ws.addEventListener('error', () => {
      // close event will fire after error, triggering reconnect
      ws.close();
    });
  }, [bonsaiId]);

  useEffect(() => {
    mountedRef.current = true;
    connect();

    return () => {
      mountedRef.current = false;
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [connect]);

  return { state: bonsaiState, isConnected, lastMessage };
}
