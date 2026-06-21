/**
 * Seed script — 塞入測試資料
 * 執行方式：npm run seed (from packages/backend)
 *
 * 會建立 3 株 Bonsai 並送入各種日誌，模擬不同健康狀態。
 */

const API = 'http://localhost:3000/api';

async function post(path: string, body: unknown) {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`POST ${path} failed ${res.status}: ${text}`);
  }
  return res.json();
}

async function get(path: string) {
  const res = await fetch(`${API}${path}`);
  return res.json();
}

// ── Log generators ─────────────────────────────────────────────────────────

function normalLog(ip: string) {
  return JSON.stringify({
    timestamp: Date.now() - Math.floor(Math.random() * 3600000),
    src_ip: ip,
    event_type: 'User Login',
    severity: Math.ceil(Math.random() * 3),
  });
}

function anomalyLog(ip: string) {
  return JSON.stringify({
    timestamp: Date.now() - Math.floor(Math.random() * 3600000),
    src_ip: ip,
    event_type: 'Suspicious Port Scan',
    severity: Math.ceil(Math.random() * 4) + 3,
  });
}

function attackLog(ip: string) {
  return JSON.stringify({
    timestamp: Date.now() - Math.floor(Math.random() * 3600000),
    src_ip: ip,
    event_type: 'SQL Injection detected',
    severity: Math.ceil(Math.random() * 3) + 7,
  });
}

function ddosLog(ip: string) {
  return JSON.stringify({
    timestamp: Date.now() - Math.floor(Math.random() * 3600000),
    src_ip: ip,
    event_type: 'DDoS flood attack',
    severity: 10,
  });
}

// ── Main ───────────────────────────────────────────────────────────────────

async function seed() {
  console.log('🌱 開始塞入測試資料...\n');

  // 清除 (restart server to reset in-memory state if needed)
  // 建立 3 株 Bonsai
  const names = ['健康盆栽 Alpha', '受攻擊盆栽 Beta', '瀕死盆栽 Gamma'];
  const bonsais: { id: string; name: string }[] = [];

  for (const name of names) {
    try {
      const b = await post('/bonsai', { name }) as { id: string; name: string };
      bonsais.push(b);
      console.log(`✅ 建立 Bonsai: ${b.name} (${b.id})`);
    } catch (e) {
      console.error(`❌ 建立失敗: ${e}`);
    }
  }

  if (bonsais.length === 0) {
    console.error('沒有成功建立任何 Bonsai，請確認後端是否正在運行。');
    process.exit(1);
  }

  // Alpha — 健康：大量正常日誌 → vitality 升高
  if (bonsais[0]) {
    console.log(`\n📝 塞入 ${bonsais[0].name} 的日誌 (大量正常流量)...`);
    for (let i = 0; i < 20; i++) {
      await post('/logs', { bonsaiId: bonsais[0].id, raw: normalLog(`192.168.1.${(i % 20) + 1}`), format: 'json' });
    }
    for (let i = 0; i < 3; i++) {
      await post('/logs', { bonsaiId: bonsais[0].id, raw: anomalyLog('10.0.0.5'), format: 'json' });
    }
    console.log('  → 20 筆 Normal + 3 筆 Anomaly');
  }

  // Beta — 受攻擊：混合各種攻擊 → vitality 降低
  if (bonsais[1]) {
    console.log(`\n📝 塞入 ${bonsais[1].name} 的日誌 (混合攻擊)...`);
    for (let i = 0; i < 5; i++) {
      await post('/logs', { bonsaiId: bonsais[1].id, raw: normalLog(`172.16.0.${i + 1}`), format: 'json' });
    }
    for (let i = 0; i < 8; i++) {
      await post('/logs', { bonsaiId: bonsais[1].id, raw: attackLog(`203.0.113.${i + 1}`), format: 'json' });
    }
    for (let i = 0; i < 5; i++) {
      await post('/logs', { bonsaiId: bonsais[1].id, raw: anomalyLog('198.51.100.1'), format: 'json' });
    }
    console.log('  → 5 筆 Normal + 8 筆 Attack + 5 筆 Anomaly');
  }

  // Gamma — 瀕死：大量 DDoS → vitality 大幅降低
  if (bonsais[2]) {
    console.log(`\n📝 塞入 ${bonsais[2].name} 的日誌 (嚴重 DDoS)...`);
    for (let i = 0; i < 15; i++) {
      await post('/logs', { bonsaiId: bonsais[2].id, raw: ddosLog(`45.33.${i}.1`), format: 'json' });
    }
    for (let i = 0; i < 10; i++) {
      await post('/logs', { bonsaiId: bonsais[2].id, raw: attackLog(`185.220.${i}.1`), format: 'json' });
    }
    console.log('  → 15 筆 DDoS + 10 筆 Attack');
  }

  // 手動觸發 Growth Engine 批次更新（多跑幾次讓效果累積）
  console.log('\n⚙️  觸發 Growth Engine 更新 (5 次)...');
  for (let i = 0; i < 5; i++) {
    const cycleRes = await fetch(`${API}/bonsai/cycle`, { method: 'POST' });
    if (cycleRes.ok) {
      const cycleData = await cycleRes.json() as { changes: number };
      process.stdout.write(`  → 第 ${i + 1} 次: ${cycleData.changes} 株更新\n`);
    }
    // 每次 cycle 之間模擬繼續送日誌
    if (bonsais[0] && i < 3) {
      for (let j = 0; j < 10; j++) {
        await post('/logs', { bonsaiId: bonsais[0].id, raw: normalLog(`192.168.2.${j + 1}`), format: 'json' });
      }
    }
    if (bonsais[2] && i < 3) {
      for (let j = 0; j < 5; j++) {
        await post('/logs', { bonsaiId: bonsais[2].id, raw: ddosLog(`45.33.${i * 10 + j}.1`), format: 'json' });
      }
      for (let j = 0; j < 5; j++) {
        await post('/logs', { bonsaiId: bonsais[2].id, raw: attackLog(`185.220.${j}.1`), format: 'json' });
      }
    }
  }

  // 顯示結果
  console.log('\n📊 目前 Bonsai 列表:');
  const list = await get('/bonsai') as Array<{ id: string; name: string; vitality: number; growthStage: string }>;
  for (const b of list) {
    const bar = '█'.repeat(Math.floor(b.vitality / 10)) + '░'.repeat(10 - Math.floor(b.vitality / 10));
    console.log(`  - ${b.name}: [${bar}] ${b.vitality} (${b.growthStage})`);
  }

  console.log('\n✨ 測試資料塞入完成！請到瀏覽器 http://localhost:5173 查看結果。');
}

seed().catch(console.error);
