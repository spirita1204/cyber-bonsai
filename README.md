# 🌱 賽博盆栽 — Cyber Bonsai

> 將資安日誌轉化為虛擬盆栽的生命力，透過賽博龐克美學即時視覺化你的網路安全狀態。

**🔴 Live Demo：[spirita1204.github.io/cyber-bonsai](https://spirita1204.github.io/cyber-bonsai/)**

---

## 📖 專案簡介

Cyber Bonsai 是一套以資安日誌（Security Logs）為核心驅動力的 AI 虛擬生態系互動體驗。系統將真實資安日誌資料轉化為虛擬盆栽的生長能量：

- **正常流量** → 盆栽成長（+活力）
- **異常行為** → 盆栽受傷（-活力）
- **攻擊事件** → 盆栽大幅受損（--活力）

每株盆栽代表一個獨立的受監控環境（伺服器、服務、網段），其視覺外觀即時反映該環境的資安健康程度。

---

## 🤖 開發方式：透過 Kiro Spec 驅動開發

本專案完全使用 **[Kiro](https://kiro.dev)** 的 Spec 功能進行開發。Kiro 是 AWS 推出的 AI 驅動開發環境，其 Spec 功能將開發流程拆分為三個階段：

### Kiro Spec 工作流程

```
Requirements → Design → Tasks → Implementation
```

#### 1. Requirements（需求文件）
定義系統的使用者故事與驗收條件。本專案包含 8 大需求群組：
- 需求 1：資安日誌接收與解析（JSON / CEF / Syslog）
- 需求 2：日誌分類與能量轉換（Normal / Anomaly / Attack）
- 需求 3：盆栽生命週期與成長系統（Vitality / Growth Stage）
- 需求 4：賽博龐克視覺呈現（2D Canvas / 霓虹效果）
- 需求 5：主控台介面 Dashboard
- 需求 6：通知與警示系統（Webhook / 靜音）
- 需求 7：多盆栽管理（最多 20 株）
- 需求 8：資料持久化與歷史分析

📄 完整需求：[.kiro/specs/cyber-bonsai/requirements.md](.kiro/specs/cyber-bonsai/requirements.md)

#### 2. Design（設計文件）
Kiro 根據需求自動生成系統架構設計，包含：
- 系統架構圖（Frontend / Backend / WebSocket / DB）
- 各模組介面定義（TypeScript interfaces）
- 資料模型（PostgreSQL DDL）
- 29 個 Correctness Properties（屬性驗證定義）

📄 完整設計：[.kiro/specs/cyber-bonsai/design.md](.kiro/specs/cyber-bonsai/design.md)

#### 3. Tasks（任務清單）
Kiro 將設計拆解為 71 個可執行任務，包含依賴關係 DAG：

```
Wave 0: DB Schema, TypeScript Types
Wave 1: Log Parsers
Wave 2: LogIngestionEngine, ClassifierStrategy
Wave 3: MLClassifierStrategy, Energy Calculator
...
Wave 14: Integration Tests
```

📄 完整任務：[.kiro/specs/cyber-bonsai/tasks.md](.kiro/specs/cyber-bonsai/tasks.md)

#### 開發成果
Kiro 自動執行所有任務，生成完整的實作程式碼與測試：

| 項目 | 數量 |
|------|------|
| 後端測試 | 246 個（12 test suites）|
| 前端測試 | 83 個（4 test suites）|
| 完成任務 | 34 / 71（其餘為選用的屬性測試）|
| 開發時間 | Spec 定義後自動生成 |

---

## 🏗️ 系統架構

```
┌─────────────────────────────────────────────────────────┐
│                   Frontend (Browser)                     │
│  ┌─────────────────┐  ┌────────────────────────────┐   │
│  │  Dashboard       │  │  2D Canvas Renderer         │   │
│  │  (React SPA)     │  │  (賽博龐克視覺 / 7 Layers)  │   │
│  └─────────────────┘  └────────────────────────────┘   │
└──────────────────┬────────────────────┬─────────────────┘
                   │ REST API           │ WebSocket
┌──────────────────┼────────────────────┼─────────────────┐
│              Backend (Node.js + Express)                 │
│  Log_Ingestion_Engine  │  Growth_Engine                  │
│  Log_Classifier        │  Notification_System            │
└──────────────────┬─────────────────────────────────────┘
                   │
          PostgreSQL / In-Memory Store
```

---

## 🛠️ 技術棧

| 層次 | 技術 |
|------|------|
| Frontend | React 18 + TypeScript + Vite |
| Canvas 渲染 | HTML5 2D Canvas API（7 層合成架構）|
| Backend | Node.js + Express + TypeScript |
| 即時推送 | WebSocket（ws library）|
| 資料庫 | PostgreSQL（含 migration script）|
| 測試 | Jest（後端）+ Vitest（前端）+ fast-check（PBT）|
| AI 分類 | Rule-Based Strategy + ML Microservice（可選）|

---

## 📦 專案結構

```
KiroPractice/
├── .kiro/specs/cyber-bonsai/    ← Kiro Spec 文件
│   ├── requirements.md           ← 需求文件
│   ├── design.md                 ← 設計文件
│   └── tasks.md                  ← 任務清單
│
├── packages/
│   ├── backend/                  ← Node.js + Express 後端
│   │   ├── src/
│   │   │   ├── api/              ← REST API 路由
│   │   │   ├── classification/   ← 日誌分類器
│   │   │   ├── growth/           ← 盆栽成長引擎
│   │   │   ├── ingestion/        ← 日誌解析引擎
│   │   │   ├── notification/     ← 通知系統
│   │   │   ├── store/            ← 資料存取層
│   │   │   └── websocket/        ← WebSocket Server
│   │   └── migrations/           ← PostgreSQL DDL
│   │
│   └── frontend/                 ← React SPA 前端
│       └── src/
│           ├── api/              ← API 客戶端 + Mock 資料
│           ├── components/       ← React 組件
│           ├── context/          ← 全域狀態
│           ├── hooks/            ← useWebSocket 等
│           └── renderer/         ← 2D Canvas 渲染器
│
└── .github/workflows/deploy.yml  ← GitHub Pages 自動部署
```

---

## 🚀 本機開發

### 前置條件
- Node.js 18+
- PostgreSQL（可選，目前使用 in-memory store）

### 安裝與啟動

```bash
# 安裝依賴
npm install

# 啟動後端（port 3000）
cd packages/backend
npm run dev

# 啟動前端（port 5173）
cd packages/frontend
npm run dev
```

瀏覽器開啟 `http://localhost:5173`

### 塞入測試資料

```bash
cd packages/backend
npm run seed
```

會建立 3 株示範盆栽（健康 / 受攻擊 / 瀕死），並自動觸發 Growth Engine 更新。

### 送入日誌

```bash
# 取得 Bonsai ID
curl http://localhost:3000/api/bonsai

# 送入 JSON 格式日誌
curl -X POST http://localhost:3000/api/logs \
  -H "Content-Type: application/json" \
  -d '{
    "bonsaiId": "<你的Bonsai ID>",
    "raw": "{\"timestamp\":1700000000000,\"src_ip\":\"1.2.3.4\",\"event_type\":\"SQL Injection\",\"severity\":9}",
    "format": "json"
  }'

# 手動觸發 Growth Engine 更新
curl -X POST http://localhost:3000/api/bonsai/cycle
```

---

## 🧪 執行測試

```bash
# 後端測試（246 tests）
cd packages/backend && npm test

# 前端測試（83 tests）
cd packages/frontend && npm test
```

---

## 🌿 盆栽視覺說明

| Growth Stage | 活力範圍 | 視覺效果 |
|-------------|---------|---------|
| 幼苗 Seedling | 10–29 | 稀疏枝葉、微弱光暈 |
| 成長 Growing | 30–59 | 中等密度、中等光暈 |
| 成熟 Mature | 60–100 | 完整樹冠、粒子效果、明亮光暈 |
| 衰老 Withering | 0–9 | 下垂枝葉、紅色、極微弱光暈 |

霓虹顏色由活力決定：
- 🟢 `vitality > 60` → 綠色霓虹（健康）
- 🟡 `vitality 30–60` → 黃色霓虹（警告）
- 🔴 `vitality < 30` → 紅色霓虹（危險）

---

## 📡 API 文件

| Method | Endpoint | 說明 |
|--------|----------|------|
| `GET` | `/api/bonsai` | 列出所有盆栽 |
| `POST` | `/api/bonsai` | 建立新盆栽 `{name}` |
| `DELETE` | `/api/bonsai/:id` | 軟刪除盆栽 |
| `POST` | `/api/bonsai/cycle` | 手動觸發 Growth Engine |
| `POST` | `/api/logs` | 送入單筆日誌 |
| `POST` | `/api/logs/batch` | 批次送入（最多 1000 筆）|
| `GET` | `/api/bonsai/:id/stats` | 24 小時事件統計 |
| `GET` | `/api/bonsai/:id/logs` | 日誌搜尋（支援篩選）|
| `GET` | `/api/bonsai/:id/vitality-trend` | 活力趨勢（1d/7d/30d）|
| `GET` | `/api/bonsai/:id/export` | CSV 匯出（最大 30 天）|

---

## 📝 License

MIT

---

*本專案由 [Kiro](https://kiro.dev) AI 開發環境透過 Spec 驅動開發自動生成。*
