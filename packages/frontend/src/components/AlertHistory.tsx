/**
 * AlertHistory — shows the last 100 alerts for a bonsai.
 * Requirements: 6.4, 8.4
 */
import React, { useEffect, useState } from 'react';
import { api, AlertRecord } from '../api/client';

interface Props {
  bonsaiId: string;
}

function webhookStatusColor(status: AlertRecord['webhookStatus']): string {
  if (status === 'sent') return '#00ff88';
  if (status === 'failed') return '#ff4444';
  return '#ffcc00';
}

function levelColor(level: string): string {
  return level === 'red' ? '#ff4444' : '#ffcc00';
}

export function AlertHistory({ bonsaiId }: Props) {
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = await api.getAlertHistory(bonsaiId);
        if (!cancelled) setAlerts(data);
      } catch {
        if (!cancelled) setError('無法載入警示歷史。');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => { cancelled = true; };
  }, [bonsaiId]);

  return (
    <div>
      <h3 style={{ color: '#00ffcc', marginBottom: 12 }}>警示歷史（最近 100 筆）</h3>

      {loading && <div style={{ color: '#888', fontSize: 13 }}>載入中…</div>}
      {error && <div style={{ color: '#ff4444', fontSize: 13 }} role="alert">{error}</div>}

      {!loading && !error && alerts.length === 0 && (
        <div style={{ color: '#555', fontSize: 13 }}>尚無任何警示記錄。</div>
      )}

      {alerts.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ color: '#00ffcc', borderBottom: '1px solid #333' }}>
                <th style={thStyle}>等級</th>
                <th style={thStyle}>活力</th>
                <th style={thStyle}>時間</th>
                <th style={thStyle}>Webhook 狀態</th>
                <th style={thStyle}>重試次數</th>
              </tr>
            </thead>
            <tbody>
              {alerts.map((alert) => (
                <tr key={alert.id} style={{ borderBottom: '1px solid #1a1a2e' }}>
                  <td style={{ ...tdStyle, color: levelColor(alert.payload.level), fontWeight: 'bold' }}>
                    {alert.payload.level === 'red' ? '🔴 紅色' : '🟡 黃色'}
                  </td>
                  <td style={tdStyle}>{alert.payload.vitality}</td>
                  <td style={tdStyle}>{new Date(alert.payload.timestamp).toLocaleString()}</td>
                  <td style={{ ...tdStyle, color: webhookStatusColor(alert.webhookStatus) }}>
                    {alert.webhookStatus}
                  </td>
                  <td style={{ ...tdStyle, textAlign: 'center' }}>{alert.retryCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const thStyle: React.CSSProperties = {
  textAlign: 'left',
  padding: '4px 8px',
  fontWeight: 'normal',
};

const tdStyle: React.CSSProperties = {
  padding: '4px 8px',
  color: '#aaa',
};
