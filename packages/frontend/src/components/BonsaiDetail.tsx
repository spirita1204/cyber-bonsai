/**
 * BonsaiDetail — main bonsai view.
 * Requirements: 5.1, 5.2, 5.3, 5.5, 5.6, 4.3
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, EventStats, TrendData, LogEvent } from '../api/client';
import { BonsaiRenderer, BonsaiState as RendererBonsaiState } from '../renderer/BonsaiRenderer';
import { LogSearch } from './LogSearch';
import { AlertHistory } from './AlertHistory';
import { useWebSocket } from '../hooks/useWebSocket';

interface Props { bonsaiId: string; onBack: () => void; }
type TrendRange = '1d' | '7d' | '30d';

function statusBarColor(v: number) { return v > 60 ? '#00ff88' : v >= 30 ? '#ffcc00' : '#ff4444'; }
function statusBarLabel(v: number) { return v > 60 ? '健康' : v >= 30 ? '警告' : '危險'; }

export function BonsaiDetail({ bonsaiId, onBack }: Props) {
  const [vitality, setVitality] = useState(50);
  const [stats, setStats] = useState<EventStats | null>(null);
  const [trend, setTrend] = useState<TrendData | null>(null);
  const [trendRange, setTrendRange] = useState<TrendRange>('1d');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [clickedLogs, setClickedLogs] = useState<LogEvent[] | null>(null);
  const [clickedLogsLoading, setClickedLogsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'logs' | 'alerts'>('logs');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<BonsaiRenderer | null>(null);
  const { state: wsState, isConnected, lastMessage } = useWebSocket(bonsaiId);

  useEffect(() => {
    if (wsState) {
      setVitality(wsState.vitality);
      rendererRef.current?.updateState({
        ...wsState,
        createdAt: new Date(wsState.createdAt),
        vitality0Since: wsState.vitality0Since ? new Date(wsState.vitality0Since) : null,
      } as RendererBonsaiState);
    }
  }, [wsState]);

  useEffect(() => {
    if (lastMessage?.type === 'attack') rendererRef.current?.triggerAttackAnimation();
  }, [lastMessage]);

  const loadData = useCallback(async (range: TrendRange) => {
    setLoadError(null);
    try {
      const [s, t] = await Promise.all([api.getEventStats(bonsaiId), api.getVitalityTrend(bonsaiId, range)]);
      setStats(s); setTrend(t);
    } catch { setLoadError('資料載入失敗，請稍後再試。'); }
  }, [bonsaiId]);

  useEffect(() => { void loadData(trendRange); }, [loadData, trendRange]);
  useEffect(() => { const id = setInterval(() => { void loadData(trendRange); }, 60_000); return () => clearInterval(id); }, [loadData, trendRange]);

  useEffect(() => {
    const tid = setTimeout(async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const renderer = new BonsaiRenderer();
      renderer.mount(canvas, bonsaiId);
      rendererRef.current = renderer;
      try {
        const list = await api.listBonsai();
        const b = list.find(x => x.id === bonsaiId);
        if (b && rendererRef.current) {
          rendererRef.current.updateState({ id: b.id, name: b.name, vitality: b.vitality, growthStage: b.growthStage, isDead: b.isDead, createdAt: new Date(b.createdAt), vitality0Since: null, accumulatedPositiveEnergy: 0, accumulatedNegativeEnergy: 0 });
          setVitality(b.vitality);
        }
      } catch {
        rendererRef.current?.updateState({ id: bonsaiId, name: '', vitality: 50, growthStage: 'Seedling', isDead: false, createdAt: new Date(), vitality0Since: null, accumulatedPositiveEnergy: 0, accumulatedNegativeEnergy: 0 });
      }
    }, 0);
    return () => { clearTimeout(tid); rendererRef.current?.destroy(); rendererRef.current = null; };
  }, [bonsaiId]);

  async function handleTrendClick(ts: string) {
    setClickedLogsLoading(true); setClickedLogs(null);
    try { setClickedLogs(await api.getLogsAround(bonsaiId, ts)); }
    catch { setClickedLogs([]); }
    finally { setClickedLogsLoading(false); }
  }

  const barColor = statusBarColor(vitality);

  return (
    <div style={{ padding: 20, maxWidth: 900, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <button onClick={onBack} style={{ background: 'none', border: '1px solid #444', color: '#aaa', padding: '4px 10px', borderRadius: 4, cursor: 'pointer' }}>← 返回</button>
        <span style={{ fontSize: 12, color: '#666' }}>{isConnected ? '🟢 即時連線中' : '🔴 未連線'}</span>
      </div>

      <div style={{ background: barColor, borderRadius: 6, padding: '8px 16px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', color: '#000', fontWeight: 'bold' }} role="status">
        <span>{statusBarLabel(vitality)}</span>
        <span>活力值: {vitality}</span>
      </div>

      {loadError && <div style={{ color: '#ff4444', fontSize: 12, marginBottom: 10 }} role="alert">{loadError}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 20 }}>
        <div style={{ background: '#111118', borderRadius: 8, padding: 12, border: '1px solid #1e1e2e' }}>
          <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>盆栽視覺渲染</div>
          <canvas ref={canvasRef} width={340} height={280} style={{ display: 'block', borderRadius: 4, background: '#0a0a0f', width: '100%' }} aria-label="Bonsai canvas" />
        </div>
        <div style={{ background: '#111118', borderRadius: 8, padding: 16, border: '1px solid #1e1e2e' }}>
          <div style={{ fontSize: 12, color: '#666', marginBottom: 12 }}>24 小時事件統計</div>
          {stats ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <StatRow label="正常事件" count={stats.normalCount} color="#00ff88" />
              <StatRow label="異常事件" count={stats.anomalyCount} color="#ffcc00" />
              <StatRow label="攻擊事件" count={stats.attackCount} color="#ff4444" />
            </div>
          ) : <div style={{ color: '#555', fontSize: 13 }}>載入中…</div>}
        </div>
      </div>

      <div style={{ background: '#111118', borderRadius: 8, padding: 16, marginBottom: 20, border: '1px solid #1e1e2e' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 12, color: '#666' }}>Vitality 趨勢</span>
          <div style={{ display: 'flex', gap: 6 }}>
            {(['1d', '7d', '30d'] as TrendRange[]).map(r => (
              <button key={r} onClick={() => setTrendRange(r)} style={{ background: trendRange === r ? '#00ffcc22' : 'transparent', border: `1px solid ${trendRange === r ? '#00ffcc' : '#333'}`, color: trendRange === r ? '#00ffcc' : '#666', padding: '3px 10px', borderRadius: 4, cursor: 'pointer', fontSize: 11 }}>{r}</button>
            ))}
          </div>
        </div>
        {trend ? (
          <>
            <TrendTable points={trend.points} onPointClick={handleTrendClick} />
            {clickedLogsLoading && <div style={{ color: '#888', fontSize: 12, marginTop: 8 }}>載入日誌中…</div>}
            {clickedLogs !== null && !clickedLogsLoading && (
              <div style={{ marginTop: 10, padding: 10, background: '#0a0a0f', borderRadius: 4 }}>
                <div style={{ fontSize: 12, color: '#00ffcc', marginBottom: 6 }}>±5 分鐘日誌事件</div>
                {clickedLogs.length === 0
                  ? <div style={{ color: '#555', fontSize: 12 }}>該時段無日誌事件</div>
                  : clickedLogs.map(log => (
                      <div key={log.id} style={{ fontSize: 11, color: '#aaa', marginBottom: 3 }}>
                        {new Date(log.timestamp).toLocaleString()} — {log.classification} — {log.eventType} — {log.sourceIp}
                      </div>
                    ))
                }
              </div>
            )}
          </>
        ) : <div style={{ color: '#555', fontSize: 13 }}>載入中…</div>}
      </div>

      <div style={{ background: '#111118', borderRadius: 8, padding: 16, border: '1px solid #1e1e2e' }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          {(['logs', 'alerts'] as const).map(tab => (
            <button key={tab} onClick={() => setActiveTab(tab)} style={{ background: activeTab === tab ? '#00ffcc22' : 'transparent', border: `1px solid ${activeTab === tab ? '#00ffcc' : '#333'}`, color: activeTab === tab ? '#00ffcc' : '#666', padding: '4px 14px', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}>
              {tab === 'logs' ? '日誌搜尋' : '警示歷史'}
            </button>
          ))}
        </div>
        {activeTab === 'logs' ? <LogSearch bonsaiId={bonsaiId} /> : <AlertHistory bonsaiId={bonsaiId} />}
      </div>
    </div>
  );
}

function StatRow({ label, count, color }: { label: string; count: number; color: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
      <span style={{ color: '#aaa' }}>{label}</span>
      <span style={{ color, fontWeight: 'bold' }}>{count}</span>
    </div>
  );
}

function TrendTable({ points, onPointClick }: { points: Array<{ timestamp: string; vitality: number }>; onPointClick: (ts: string) => void }) {
  if (points.length === 0) return <div style={{ color: '#555', fontSize: 13 }}>無趨勢資料。</div>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ borderCollapse: 'collapse', fontSize: 11, width: '100%' }}>
        <thead>
          <tr style={{ color: '#555' }}>
            <th style={{ textAlign: 'left', padding: '2px 6px', fontWeight: 'normal' }}>時間</th>
            <th style={{ textAlign: 'right', padding: '2px 6px', fontWeight: 'normal' }}>活力</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p, i) => (
            <tr key={i} onClick={() => onPointClick(p.timestamp)} style={{ cursor: 'pointer', borderBottom: '1px solid #1a1a2e' }} title="點擊查看 ±5 分鐘日誌">
              <td style={{ padding: '3px 6px', color: '#888' }}>{new Date(p.timestamp).toLocaleString()}</td>
              <td style={{ padding: '3px 6px', color: '#00ffcc', textAlign: 'right' }}>{p.vitality}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ color: '#555', fontSize: 10, marginTop: 4 }}>點擊任意列查看該時段附近日誌</div>
    </div>
  );
}
