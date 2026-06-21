/**
 * LogSearch — log event search with filtering and CSV export.
 * Requirements: 5.4, 8.4
 */
import React, { useState } from 'react';
import { api, LogEvent, LogSearchParams } from '../api/client';

interface Props {
  bonsaiId: string;
}

const CLASSIFICATION_OPTIONS = ['All', 'Normal', 'Anomaly', 'Attack'] as const;

function classificationColor(c: string): string {
  if (c === 'Attack') return '#ff4444';
  if (c === 'Anomaly') return '#ffcc00';
  return '#00ff88';
}

export function LogSearch({ bonsaiId }: Props) {
  const [type, setType] = useState<'All' | 'Normal' | 'Anomaly' | 'Attack'>('All');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sourceIp, setSourceIp] = useState('');
  const [results, setResults] = useState<LogEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  async function handleSearch() {
    setLoading(true);
    setError(null);
    try {
      const params: LogSearchParams = { type, sourceIp: sourceIp.trim() || undefined };
      if (from) params.from = new Date(from).toISOString();
      if (to) params.to = new Date(to).toISOString();
      const data = await api.searchLogs(bonsaiId, params);
      setResults(data);
    } catch {
      setError('搜尋失敗，請稍後再試。');
    } finally {
      setLoading(false);
    }
  }

  async function handleExport() {
    if (!from || !to) {
      setError('請選擇匯出的起始與結束時間。');
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const res = await api.exportLogs(bonsaiId, new Date(from).toISOString(), new Date(to).toISOString());
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bonsai-${bonsaiId}-logs.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('匯出失敗，請確認時間範圍不超過 30 天。');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div>
      <h3 style={{ color: '#00ffcc', marginBottom: 12 }}>日誌搜尋</h3>

      {/* Filters */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 12, alignItems: 'flex-end' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
          類型
          <select
            value={type}
            onChange={(e) => setType(e.target.value as typeof type)}
            style={selectStyle}
          >
            {CLASSIFICATION_OPTIONS.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
          開始時間
          <input
            type="datetime-local"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            style={inputStyle}
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
          結束時間
          <input
            type="datetime-local"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            style={inputStyle}
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
          來源 IP
          <input
            type="text"
            value={sourceIp}
            onChange={(e) => setSourceIp(e.target.value)}
            placeholder="192.168.0.1"
            style={{ ...inputStyle, width: 130 }}
          />
        </label>

        <button onClick={() => void handleSearch()} disabled={loading} style={btnStyle}>
          {loading ? '搜尋中…' : '🔍 搜尋'}
        </button>

        <button onClick={() => void handleExport()} disabled={exporting} style={{ ...btnStyle, borderColor: '#00ccff', color: '#00ccff' }}>
          {exporting ? '匯出中…' : '⬇ 匯出 CSV'}
        </button>
      </div>

      {error && (
        <div style={{ color: '#ff4444', fontSize: 12, marginBottom: 8 }} role="alert">
          {error}
        </div>
      )}

      {/* Results table */}
      {results.length === 0 ? (
        <div style={{ color: '#555', fontSize: 13 }}>無搜尋結果。</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ color: '#00ffcc', borderBottom: '1px solid #333' }}>
                <th style={thStyle}>時間</th>
                <th style={thStyle}>來源 IP</th>
                <th style={thStyle}>事件類型</th>
                <th style={thStyle}>嚴重度</th>
                <th style={thStyle}>分類</th>
              </tr>
            </thead>
            <tbody>
              {results.map((log) => (
                <tr key={log.id} style={{ borderBottom: '1px solid #1a1a2e' }}>
                  <td style={tdStyle}>{new Date(log.timestamp).toLocaleString()}</td>
                  <td style={tdStyle}>{log.sourceIp}</td>
                  <td style={tdStyle}>{log.eventType}</td>
                  <td style={{ ...tdStyle, textAlign: 'center' }}>{log.severity}</td>
                  <td style={{ ...tdStyle, color: classificationColor(log.classification) }}>
                    {log.classification}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ color: '#666', fontSize: 11, marginTop: 6 }}>
            共 {results.length} 筆
          </div>
        </div>
      )}
    </div>
  );
}

// ── Shared micro-styles ────────────────────────────────────────────────────

const inputStyle: React.CSSProperties = {
  background: '#111',
  border: '1px solid #333',
  color: '#ccc',
  padding: '4px 8px',
  borderRadius: 4,
  fontSize: 12,
};

const selectStyle: React.CSSProperties = {
  ...inputStyle,
  width: 90,
};

const btnStyle: React.CSSProperties = {
  background: 'transparent',
  border: '1px solid #00ffcc',
  color: '#00ffcc',
  padding: '5px 12px',
  borderRadius: 4,
  cursor: 'pointer',
  fontSize: 12,
  alignSelf: 'flex-end',
};

const thStyle: React.CSSProperties = {
  textAlign: 'left',
  padding: '4px 8px',
  fontWeight: 'normal',
};

const tdStyle: React.CSSProperties = {
  padding: '4px 8px',
  color: '#aaa',
};
