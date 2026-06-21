/**
 * BonsaiOverview — grid of all bonsai thumbnails.
 * Requirements: 7.1, 7.4, 7.5, 7.6
 */
import { useState } from 'react';
import { useAppContext } from '../context/AppContext';
import { BonsaiThumbnail } from './BonsaiThumbnail';
import { api, ApiError } from '../api/client';

const IS_DEMO = (import.meta as { env?: { VITE_DEMO_MODE?: string } }).env?.VITE_DEMO_MODE === 'true';

export function BonsaiOverview() {
  const { bonsaiList, bonsaiListLoading, setSelectedBonsaiId, refreshBonsaiList } = useAppContext();
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function handleCreate() {
    const name = window.prompt('請輸入新 Bonsai 的名稱:');
    if (!name?.trim()) return;
    setCreating(true);
    setError(null);
    try {
      await api.createBonsai(name.trim());
      await refreshBonsaiList();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('已達 Bonsai 數量上限（20 株），請先刪除現有 Bonsai 後再建立新的。');
      } else {
        setError('建立 Bonsai 失敗，請稍後再試。');
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.deleteBonsai(id);
      await refreshBonsaiList();
    } catch {
      setError('刪除 Bonsai 失敗，請稍後再試。');
    }
  }

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: 24, color: '#00ffcc' }}>🌱 賽博盆栽管理</h1>
        {!IS_DEMO && (
          <button
            onClick={() => void handleCreate()}
            disabled={creating}
            style={{ background: '#00ffcc22', border: '1px solid #00ffcc', color: '#00ffcc', padding: '6px 14px', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
          >
            {creating ? '建立中…' : '＋ 建立 Bonsai'}
          </button>
        )}
      </div>

      {IS_DEMO && (
        <div style={{ background: '#00ffcc11', border: '1px solid #00ffcc44', borderRadius: 6, padding: '10px 16px', marginBottom: 16, fontSize: 12, color: '#00ffcc99' }}>
          🎭 <strong style={{ color: '#00ffcc' }}>Demo 模式</strong> — 顯示模擬資料。
          部署完整版請參考 <a href="https://github.com/spirita1204/cyber-bonsai#readme" target="_blank" rel="noreferrer" style={{ color: '#00ffcc' }}>README</a>
        </div>
      )}

      {error && (
        <div style={{ background: '#ff444422', border: '1px solid #ff4444', borderRadius: 6, padding: '10px 14px', color: '#ff4444', marginBottom: 16, fontSize: 13 }} role="alert">
          {error}
          <button onClick={() => setError(null)} style={{ marginLeft: 10, background: 'none', border: 'none', color: '#ff4444', cursor: 'pointer' }}>✕</button>
        </div>
      )}

      {bonsaiListLoading ? (
        <div style={{ color: '#888', textAlign: 'center', marginTop: 40 }}>載入中…</div>
      ) : bonsaiList.length === 0 ? (
        <div style={{ color: '#555', textAlign: 'center', marginTop: 40, fontSize: 14 }}>
          尚無任何 Bonsai，請建立第一株。
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 16 }}>
          {bonsaiList.map((b) => (
            <BonsaiThumbnail
              key={b.id}
              bonsai={b}
              onSelect={() => setSelectedBonsaiId(b.id)}
              onDelete={() => void handleDelete(b.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
