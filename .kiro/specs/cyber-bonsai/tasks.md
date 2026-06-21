# Implementation Plan：賽博盆栽（Cyber Bonsai）

## Overview

本實作計畫將「賽博盆栽」功能拆解為 12 個主要任務群組，依照依賴關係從基礎設施、後端核心邏輯，逐步延伸至前端視覺、即時推送與測試驗證。技術棧為 React + TypeScript（前端）、Node.js + Express（後端）、PostgreSQL（持久化）、WebSocket（即時推送）、HTML5 2D Canvas（視覺渲染）與 fast-check（屬性測試）。

---

## Tasks

- [x] 1. 專案初始化與資料庫設置
  - 初始化 monorepo 結構：`packages/backend`（Node.js + Express）與 `packages/frontend`（React + TypeScript + Vite）
  - 安裝後端依賴：`express`, `ws`, `pg`, `uuid`, `node-cron`, `zod`（版本鎖定）
  - 安裝前端依賴：`react`, `react-dom`, `typescript`, `fast-check`（版本鎖定）
  - 設定 TypeScript `tsconfig.json`（嚴格模式）for both packages
  - 建立 PostgreSQL 連線設定與環境變數範本 `.env.example`
  - 設定 Jest（後端）與 Vitest（前端）測試框架
  - _Requirements: 1.1, 2.7, 8.1, 8.2_

- [x] 2. 資料模型與資料庫 Schema
  - [x] 2.1 建立 PostgreSQL DDL migration 腳本
    - 建立 `bonsai` 資料表（含 vitality CHECK、archived_at、acc_positive/negative_energy 欄位）
    - 建立 `bonsai_state_history` 資料表與複合索引 `idx_bshistory_bonsai_time`
    - 建立 `log_event` 資料表與三個索引（time、classification、source_ip）
    - 建立 `alert_record` 資料表與索引
    - 建立 `storage_metadata` 資料表
    - _Requirements: 3.7, 8.1, 8.2_

  - [x] 2.2 定義後端共用 TypeScript 介面與型別
    - 定義 `LogEvent`, `IngestionError`, `BatchResult`, `ClassifiedEvent`, `BonsaiState`, `BonsaiStateChange`, `GrowthStage`, `AlertPayload`, `AlertRecord`, `TrendData`, `EventStats`, `LogSearchQuery` 型別
    - 定義 `LogFormat` union type 與所有 error code 常數
    - _Requirements: 1.4, 2.1, 3.1, 6.1_

  - [ ]* 2.3 撰寫 Property 26 的屬性測試：新建 Bonsai 唯一 ID 與初始狀態
    - **Property 26: 新建立的 Bonsai 必須具有唯一 ID 且初始值正確**
    - **Validates: Requirements 7.3**

- [x] 3. Log_Ingestion_Engine（日誌接收與解析）
  - [x] 3.1 實作三種日誌格式的 Parser
    - 實作 `JsonLogParser`：驗證 JSON schema，提取四個必要欄位
    - 實作 `CefLogParser`：解析 CEF header（`CEF:Version|Device|...`），映射欄位
    - 實作 `SyslogParser`：解析 RFC 5424 / BSD Syslog，轉換 severity 至 1–10
    - 每個 parser 統一回傳 `NormalizedLog`，解析器超時 fallback 回傳 `INVALID_FORMAT`
    - _Requirements: 1.1, 1.2, 1.3_

  - [ ]* 3.2 撰寫 Property 1 的屬性測試：無效格式必回傳 IngestionError
    - **Property 1: 任意輸入字串，若不符合 JSON/CEF/Syslog 三種格式，必回傳含非空 message 的 IngestionError**
    - **Validates: Requirements 1.3**

  - [x] 3.3 實作 LogIngestionEngine 欄位驗證與 Log_Event 組裝
    - 實作 `submitLog(rawLog, format)`：呼叫對應 parser，驗證四個必要欄位，組裝 `LogEvent`（含 UUID、receivedAt）
    - 實作無效時間戳記修正邏輯：設置 `timestampCorrected = true`，以 `receivedAt` 替代
    - 實作缺少欄位時回傳 `MISSING_FIELDS` 錯誤，`missingFields` 精確列出缺失欄位名稱
    - 實作 `submitBatch(logs)`：超過 1000 筆回傳 `BATCH_OVERFLOW`
    - _Requirements: 1.4, 1.5, 1.6, 1.7_

  - [ ]* 3.4 撰寫 Property 2 的屬性測試：有效日誌必擷取四個必要欄位
    - **Property 2: 符合任一支援格式的有效輸入，解析後 LogEvent 必包含非 null 的 timestamp、sourceIp、eventType、severity**
    - **Validates: Requirements 1.4**

  - [ ]* 3.5 撰寫 Property 3 的屬性測試：無效時間戳記必被修正
    - **Property 3: 含無效時間戳記的日誌，LogEvent 必滿足 timestampCorrected === true 且 timestamp 值等於 receivedAt**
    - **Validates: Requirements 1.5**

  - [ ]* 3.6 撰寫 Property 4 的屬性測試：缺少欄位必精確回報欄位名稱
    - **Property 4: 格式有效但缺少一個或多個必要欄位的日誌，missingFields 陣列必精確列出所有缺失欄位名稱**
    - **Validates: Requirements 1.7**

- [x] 4. Log_Classifier（日誌分類）
  - [x] 4.1 實作 RuleBasedStrategy 與 ClassifierStrategy 介面
    - 定義 `ClassifierStrategy` 介面
    - 實作 `RuleBasedStrategy`：以 eventType 關鍵字（SQL Injection、DDoS、BruteForce 等）對照規則表分類，confidence 設為 1.0
    - _Requirements: 2.1, 2.8_

  - [ ]* 4.2 撰寫 Property 5 的屬性測試：分類結果必為三種之一
    - **Property 5: 任意 LogEvent（任何 eventType 和 severity），Log_Classifier 分類結果必為 Normal、Anomaly、Attack 三者之一**
    - **Validates: Requirements 2.1**

  - [x] 4.3 實作 MLClassifierStrategy 與 fallback 機制
    - 實作 `MLClassifierStrategy`：HTTP POST 至 ML service，30s timeout，逾時或非 2xx 自動 fallback 至 RuleBasedStrategy
    - 記錄分類失敗事件至系統錯誤日誌
    - 實作信心分數 < 0.6 時加入待審清單（ReviewQueue，容量 1000，FIFO 淘汰）
    - _Requirements: 2.5, 2.6, 2.8_

  - [ ]* 4.4 撰寫 Property 7 的屬性測試：AI 信心分數必在 [0, 1] 範圍內
    - **Property 7: AI 模型下的分類 LogEvent，其信心分數必滿足 0.0 ≤ confidence ≤ 1.0**
    - **Validates: Requirements 2.5**

  - [ ]* 4.5 撰寫 Property 8 的屬性測試：低信心事件入隊且清單容量不超過 1000
    - **Property 8: 信心分數 < 0.6 的分類事件，requiresReview 必為 true 並入隊；清單已滿 1000 筆時，最舊項目必被 FIFO 淘汰**
    - **Validates: Requirements 2.6**

  - [ ]* 4.6 撰寫 Property 9 的屬性測試：分類失敗必 fallback 至 Normal（嚴重度 1）
    - **Property 9: 導致 Log_Classifier 拋出例外或逾時的情境，回傳結果必為 Normal、severity = 1，且系統錯誤日誌中至少一筆分類失敗記錄**
    - **Validates: Requirements 2.8**

- [x] 5. Growth_Engine（盆栽成長邏輯）
  - [x] 5.1 實作 Energy_Unit 計算公式
    - 實作 `calculateEnergy(classification, severity)` 函式
    - Normal：`floor(5 - (s-1) * 4/9)`；Anomaly：`-floor(3 + (s-1) * 7/9)`；Attack：`-floor(15 + (s-1) * 35/9)`
    - _Requirements: 2.2, 2.3, 2.4_

  - [ ]* 5.2 撰寫 Property 6 的屬性測試：能量公式對三種類型的正確性
    - **Property 6: 任意整數嚴重度 s（1 ≤ s ≤ 10），Growth_Engine 依公式計算的 energyUnit 必精確符合三種分類各自的公式結果**
    - **Validates: Requirements 2.2, 2.3, 2.4**

  - [x] 5.3 實作 Growth_Engine 核心：能量累積、Vitality 更新與 Growth_Stage 判斷
    - 實作 `accumulateEnergy(bonsaiId, energyUnit)` 累積能量（不立即更新）
    - 實作 `runUpdateCycle()`：每 60 秒由 node-cron 觸發，計算 `positiveIncrease`、`negativeDecrease`，以 `clamp(0, 100)` 更新 Vitality
    - 實作 `determineGrowthStage(bonsaiAge, vitality)` 依優先順序判斷 Growth_Stage（7 天內強制 Growing）
    - 實作 per-Bonsai 互斥鎖防止並發更新
    - _Requirements: 3.1, 3.2, 3.3, 3.4_

  - [ ]* 5.4 撰寫 Property 10 的屬性測試：Vitality 必始終在 [0, 100] 且更新公式正確
    - **Property 10: 任意能量累積序列，每次 60 秒更新後 Vitality 必在 [0, 100]，且增減量精確符合 min/clamp 公式**
    - **Validates: Requirements 3.1, 3.2, 3.3**

  - [ ]* 5.5 撰寫 Property 11 的屬性測試：Growth_Stage 依優先順序正確判定
    - **Property 11: 任意 (bonsaiAge, vitality) 組合，Growth_Engine 必依優先順序回傳正確 Growth_Stage**
    - **Validates: Requirements 3.4**

  - [x] 5.6 實作 Dead Bonsai 判斷、生長歷程記錄與 Withering 通知觸發
    - 實作 `vitality0Since` 追蹤：Vitality 歸零時記錄時間戳記；持續 24 小時後標記 `isDead = true`
    - 實作 Dead Bonsai 輸入攔截：忽略後續所有 Energy_Unit，`vitality` 維持 0
    - 將每次狀態變更（vitality、growth_stage、triggered_by、changed_at）寫入 `bonsai_state_history`
    - Withering 轉變時呼叫 Notification_System
    - _Requirements: 3.5, 3.6, 3.7, 3.8_

  - [ ]* 5.7 撰寫 Property 12 的屬性測試：Withering 轉變必觸發記錄與通知
    - **Property 12: 任何導致 Growth_Stage 轉為 Withering 的更新，必在 bonsai_state_history 新增記錄，且 Notification_System 送出含 Vitality 與時間戳記的警示**
    - **Validates: Requirements 3.5**

  - [ ]* 5.8 撰寫 Property 13 的屬性測試：狀態變更歷程不得遺漏
    - **Property 13: 對 Bonsai 執行 N 次導致狀態變更的操作，bonsai_state_history 中必恰好有 N 筆記錄，每筆含正確的 vitality、growth_stage、changed_at 與非空白的 triggered_by**
    - **Validates: Requirements 3.7**

  - [ ]* 5.9 撰寫 Property 14 的屬性測試：Dead Bonsai 的 Vitality 必永遠為 0
    - **Property 14: 已標記 isDead = true 的 Bonsai，無論後續傳入任何能量輸入，vitality 必始終維持 0，且 bonsai_state_history 不得有任何新增記錄**
    - **Validates: Requirements 3.8**

- [x] 6. Checkpoint — 後端核心邏輯
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 7. 2D Canvas Renderer（視覺渲染）
  - [x] 7.1 實作 BonsaiRenderer 基礎結構與分層渲染架構
    - 實作 `mount(canvas, bonsaiId)` 與 `destroy()` 方法，建立 7 個 Canvas 渲染層（Background、Circuit overlay、Trunk & branches、Leaves、Particle、Animation、UI overlay）
    - 實作 `updateState(state: BonsaiState)` 方法，從 WebSocket 事件接收觸發
    - _Requirements: 4.1, 4.6_

  - [ ] 7.2 實作 Vitality 與 Growth_Stage 視覺映射
    - 實作霓虹顏色不透明度映射：`opacity = max(0.10, vitality / 100)`
    - 實作電路板光暈強度映射：`glow = vitality / 100`
    - 依 Growth_Stage 決定枝幹結構密度與葉片密度（Seedling/Growing/Mature/Withering 各異）
    - _Requirements: 4.1, 4.2, 4.4_

  - [ ]* 7.3 撰寫 Property 15 的屬性測試：視覺強度映射線性正確性
    - **Property 15: 任意 Vitality v（0 ≤ v ≤ 100），霓虹顏色不透明度必為 max(0.10, v/100)，電路板光暈強度必為 v/100，兩者均與 Vitality 格線性對應**
    - **Validates: Requirements 4.2, 4.4**

  - [x] 7.4 實作 Attack 動畫效果、Mature 粒子效果與 Tooltip
    - 實作 `triggerAttackAnimation()`：紅色閃爍 + 枝葉顫抖，持續 3 秒；新 Attack_Event 到達時重置計時器
    - 實作 Mature Growth_Stage 時的流動資料粒子效果（Particle layer）
    - 實作 `showTooltip(position)` / `hideTooltip()`：顯示 Vitality、Growth_Stage 與最近 min(k, 5) 筆 Log_Event；k < 5 時顯示「最近 N 筆」
    - _Requirements: 4.3, 4.5, 4.7_

  - [ ]* 7.5 撰寫 Property 16 的屬性測試：Tooltip 必顯示正確筆數的 Log_Event
    - **Property 16: 含 k 筆 Log_Event 的 Bonsai（k 可為 0），Tooltip 必顯示 min(k, 5) 筆；k < 5 時題示「最近 N 筆」（N = k）；k ≥ 5 時顯示最新 5 筆**
    - **Validates: Requirements 4.7**

- [x] 8. Notification_System（通知系統）
  - [x] 8.1 實作閾值觸發邏輯與靜音功能
    - 實作 `checkThresholds(bonsaiId, newVitality, triggeringEvent)`：黃色警示（首次低於 30）、紅色警示（首次低於 10），回升再穿越時重新觸發
    - 實作 Withering 階段每 30 分鐘重複通知（直至 Vitality 回升至 30 以上）
    - 實作 `muteAlerts(bonsaiId, duration)` / `unmuteAlerts(bonsaiId)`：靜音期間 (1/4/8 小時) 抑制所有通知
    - _Requirements: 6.1, 6.2, 6.5, 6.6_

  - [ ]* 8.2 撰寫 Property 21 的屬性測試：閾值穿越觸發次數正確性
    - **Property 21: Vitality 序列中，黃色警示觸發次數必等於從 ≥ 30 下降至 < 30 的穿越次數；紅色警示觸發次數必等於從 ≥ 10 下降至 < 10 的穿越次數**
    - **Validates: Requirements 6.1, 6.2**

  - [ ]* 8.3 撰寫 Property 24 的屬性測試：靜音期間不得送出任何通知
    - **Property 24: 任意靜音期間（1/4/8 小時）內觸發的警示事件（閾值警示或 Withering 提醒），Notification_System 不得送出任何通知**
    - **Validates: Requirements 6.6**

  - [x] 8.4 實作 Webhook 發送與重試機制
    - 實作 `sendWebhook(alertPayload)`：HTTP POST，JSON body 含 `level`、`bonsaiId`、`vitality`、`triggeringEvent`、`timestamp`
    - 實作重試佇列：失敗後 30 秒間隔重試最多 3 次；3 次全失敗後記錄 `webhook_status = 'failed'`、`retry_count = 3` 至 `alert_record`
    - 實作 `getAlertHistory(bonsaiId)`：回傳最近 100 筆（FIFO 淘汰舊記錄）
    - _Requirements: 6.3, 6.4, 6.7_

  - [ ]* 8.5 撰寫 Property 22 的屬性測試：每筆警示必觸發一次 HTTP POST 且 JSON 欄位完整
    - **Property 22: 已設定 Webhook 端點的環境，每一筆觸發的警示事件必對應恰好一次 HTTP POST，請求 body 必包含 level、bonsaiId、vitality、triggeringEvent、timestamp 欄位的合法 JSON**
    - **Validates: Requirements 6.3**

  - [ ]* 8.6 撰寫 Property 23 的屬性測試：Webhook 必重試恰好 3 次後記錄失敗
    - **Property 23: Webhook 端點永遠回傳非 2xx 或逾時的環境，Notification_System 必恰好重試 3 次（30 秒間隔），最後 alert_record 的 webhook_status 必為 failed，retry_count 必等於 3**
    - **Validates: Requirements 6.7**

- [ ] 9. Dashboard API（後端 REST API）
  - [ ] 9.1 實作 Bonsai CRUD API
    - `GET /api/bonsai`：列出所有 Bonsai（含 BonsaiSummary）
    - `POST /api/bonsai`：建立新 Bonsai（vitality 50、Seedling），第 21 株回傳 `BONSAI_LIMIT_EXCEEDED` 409
    - `DELETE /api/bonsai/:id`：軟刪除（設 `archived_at`），停止 Growth_Engine，90 天後歷史保留
    - _Requirements: 7.1, 7.3, 7.5, 7.6_

  - [ ]* 9.2 撰寫 Property 25 的屬性測試：各 Bonsai 狀態更新完全獨立
    - **Property 25: 對 Bonsai A 提交任意日誌輸入後，Bonsai B 的 vitality、growthStage、accumulatedPositiveEnergy 和 accumulatedNegativeEnergy 必保持不變**
    - **Validates: Requirements 7.2**

  - [ ]* 9.3 撰寫 Property 27 的屬性測試：已刪除 Bonsai 必停止所有狀態更新
    - **Property 27: 已確認刪除（archived_at 已設定）的 Bonsai，後續傳入任何日誌輸入不得更新 vitality、growthStage，也不得產生新的 bonsai_state_history 記錄**
    - **Validates: Requirements 7.6**

  - [x] 9.4 實作 Log_Ingestion API 與趨勢查詢 API
    - `POST /api/logs`：接收單筆日誌（呼叫 Log_Ingestion_Engine，500ms SLA）
    - `POST /api/logs/batch`：批次接收（最多 1000 筆）
    - `GET /api/bonsai/:id/vitality-trend?range=1d|7d|30d`：趨勢資料，2 秒 SLA，LRU 快取（TTL 60s）
    - _Requirements: 1.1, 1.2, 1.6, 8.3_

  - [x] 9.5 實作事件統計、日誌搜尋與 CSV 匯出 API
    - `GET /api/bonsai/:id/stats?hours=24`：回傳 normalCount、anomalyCount、attackCount
    - `GET /api/bonsai/:id/logs?type=&from=&to=&sourceIp=`：支援四維篩選
    - `GET /api/bonsai/:id/logs/around?timestamp=`：回傳 ±5 分鐘範圍內的日誌
    - `GET /api/bonsai/:id/export?from=&to=`：CSV 串流，最大 30 天，10 秒 SLA；超過 30 天回傳 `EXPORT_RANGE_EXCEEDED` 400
    - _Requirements: 5.2, 5.3, 5.4, 8.4_

  - [ ]* 9.6 撰寫 Property 17 的屬性測試：事件統計數量與資料庫一致
    - **Property 17: 已知組合的日誌集合（各分類數量），Dashboard 24 小時事件統計必回傳與資料庫實際記錄完全一致的 normalCount、anomalyCount、attackCount**
    - **Validates: Requirements 5.2**

  - [ ]* 9.7 撰寫 Property 18 的屬性測試：趨勢點查詢精確涵蓋 ±5 分鐘事件
    - **Property 18: 任意使用者點擊的時間點 T，系統回傳的 Log_Event 清單必恰好包含滿足 T - 5min ≤ timestamp ≤ T + 5min 的事件，不多不少**
    - **Validates: Requirements 5.3**

  - [ ]* 9.8 撰寫 Property 19 的屬性測試：日誌搜尋篩選器的正確性
    - **Property 19: 任意篩選條件組合（類型、時間範圍、來源 IP），搜尋結果中每筆 Log_Event 必滿足所有指定篩選條件；資料庫中所有滿足篩選條件的 Log_Event 必完整出現在結果中**
    - **Validates: Requirements 5.4**

  - [ ]* 9.9 撰寫 Property 28 的屬性測試：CSV 匯出完整性與欄位正確性
    - **Property 28: 任意指定時間範圍（≤ 30 天）的 CSV 匯出請求，匯出檔案必包含該範圍內所有 Log_Event（不多不少），且每行必含 id、timestamp、sourceIp、eventType、severity、classification 欄位；超過 30 天的請求必被拒絕**
    - **Validates: Requirements 8.4**

  - [x] 9.10 實作儲存空間監控 API 與暫停機制
    - 實作 `checkStorageUsage()`：使用率 > 80% 觸發管理員通知；> 90% 設 `is_paused = true`，新日誌回傳 `STORAGE_PAUSED` 503；降至 70% 以下自動恢復並通知管理員
    - _Requirements: 8.5, 8.6, 8.7_

  - [ ]* 9.11 撰寫 Property 29 的屬性測試：儲存空間閾值暫停與恢復正確性
    - **Property 29: 儲存空間使用率首次超過 90% 時，新日誌持久化必被暫停（is_paused = true）；使用率降至 70% 以下時，持久化必自動恢復（is_paused = false）並觸發管理員通知；80% 至 90% 之間必觸發警示但不暫停**
    - **Validates: Requirements 8.5, 8.6, 8.7**

  - [x] 9.12 實作全域錯誤處理 Middleware
    - 捕捉所有未處理例外，回傳 HTTP 500 + 錯誤追蹤 ID
    - 記錄所有錯誤至系統錯誤日誌
    - _Requirements: 1.3, 2.8_

- [x] 10. Checkpoint — 後端 API 完整性
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Dashboard 前端（React SPA）
  - [x] 11.1 建立 React 應用程式骨架與路由結構
    - 建立 App 根組件、Router（React Router）、全域狀態管理（Context 或 Zustand）
    - 建立 API 客戶端模組（fetch wrapper，含錯誤處理）
    - _Requirements: 5.1, 5.6_

  - [x] 11.2 實作多盆栽概覽視圖（Multi-Bonsai Overview）
    - 實作 `BonsaiThumbnail` 組件：縮圖顯示 Canvas 渲染、Vitality 數值、Growth_Stage 標籤
    - 實作色彩邊框：綠色（Vitality > 60）、黃色（30–60）、紅色（< 30）
    - 實作建立 Bonsai 按鈕；第 21 株顯示錯誤訊息
    - 實作刪除 Bonsai 確認對話框
    - _Requirements: 7.1, 7.4, 7.5, 7.6_

  - [ ]* 11.3 撰寫 Property 20 的屬性測試：Vitality 色彩值映射正確性
    - **Property 20: 任意 Vitality v，Dashboard 色彩條帶與多盆栽縮圖框正確顯示綠色（v > 60）、黃色（30 ≤ v ≤ 60）、紅色（v < 30）**
    - **Validates: Requirements 5.5, 7.4**

  - [x] 11.4 實作主盆栽視圖：Canvas 渲染、統計、趨勢圖與事件清單
    - 整合 `BonsaiRenderer`（Canvas 組件），lazy init
    - 實作頂部色彩條帶（依 Vitality 顯示綠/黃/紅）
    - 實作 24 小時事件統計面板（normalCount、anomalyCount、attackCount）
    - 實作 Vitality 趨勢圖（1d/7d/30d 切換，Y 軸 0–100，X 軸時間），每 60 秒刷新
    - 實作趨勢圖點擊：顯示 ±5 分鐘 Log_Event 清單；無事件時顯示「該時段無日誌事件」
    - _Requirements: 5.1, 5.2, 5.3, 5.5_

  - [x] 11.5 實作日誌搜尋組件與警示歷史面板
    - 實作可搜尋日誌事件清單，支援類型、時間範圍、來源 IP 篩選
    - 實作 CSV 匯出按鈕（呼叫匯出 API，10 秒 SLA 內觸發下載）
    - 實作警示歷史面板（最近 100 筆，含 Webhook 狀態顯示）
    - _Requirements: 5.4, 6.4, 8.4_

  - [x] 11.6 實作 Dashboard 首次載入效能最佳化（3 秒 SLA）
    - 並行發出關鍵 API 請求（BonsaiList、Stats、TrendData）
    - 實作 Canvas lazy init（非關鍵路徑）
    - 確認完整介面（Canvas、Vitality、Growth_Stage、趨勢圖、統計）在 3 秒內完成渲染
    - _Requirements: 5.6_

- [ ] 12. WebSocket 即時推送
  - [x] 12.1 實作後端 WebSocket Server
    - 建立 WebSocket Server（ws 套件），整合至 Express HTTP server
    - 實作 Bonsai 訂閱機制：client 傳送 `{ type: 'subscribe', bonsaiId }` 加入對應頻道
    - Growth_Engine `runUpdateCycle()` 完成後，將 `BonsaiState` 推送給所有訂閱該 Bonsai 的 clients
    - Attack_Event 觸發時立即推送攻擊動畫事件至相關 clients
    - _Requirements: 4.3_

  - [x] 12.2 實作前端 WebSocket Client 與 Renderer 整合
    - 實作 `useWebSocket` hook：自動重連（指數退避），管理連線狀態
    - 接收 `BonsaiState` 更新後呼叫 `BonsaiRenderer.updateState(state)`
    - 接收 Attack 動畫事件後呼叫 `BonsaiRenderer.triggerAttackAnimation()`
    - _Requirements: 4.3, 5.1_

- [ ] 13. 後端整合測試
  - [ ]* 13.1 撰寫日誌接收 → 分類 → 能量累積 → Bonsai 更新完整流程整合測試
    - 測試完整資料流：提交日誌 → 分類 → 累積 Energy → 60 秒後 Vitality 更新
    - 驗證 500ms 解析 SLA：100 並發請求下的效能測試
    - 驗證 WebSocket 推送：Bonsai 狀態更新後 client 收到正確訊息
    - _Requirements: 1.2, 2.7_

  - [ ]* 13.2 撰寫趨勢查詢、Dashboard SLA 與資料保留策略整合測試
    - 趨勢圖查詢 2 秒 SLA：30 天資料集下的查詢效能
    - Dashboard 首次載入 3 秒 SLA：端對端計時
    - 資料保留策略：Bonsai history 90 天、Log 30 天 DB retention 設定驗證
    - Withering 30 分鐘通知：mock timer 驗證通知觸發次數
    - _Requirements: 5.6, 8.1, 8.2, 8.3_

- [x] 14. 最終 Checkpoint — 所有測試通過
  - Ensure all tests pass, ask the user if questions arise.

---

## Notes

- 標記 `*` 的子任務為選用（屬性測試與整合測試），可視開發節奏跳過以加快 MVP 進度
- 每個任務皆標注對應的需求編號，確保完整的需求追溯性
- Checkpoint 任務用於確認階段性成果，避免累積未發現的問題
- 所有 PBT 屬性測試使用 fast-check，每個屬性至少執行 100 次迭代（`{ numRuns: 100 }`）
- 屬性測試發現反例時，fast-check 會自動 shrinking 縮小至最小失敗案例
- 後端測試框架：Jest；前端測試框架：Vitest
- 資安相關的輸入驗證（Source IP 格式、Severity 範圍、timestamp 溢位）已在 Log_Ingestion_Engine 實作中涵蓋
- CSV 匯出採串流寫入，逐批讀取 DB 避免記憶體溢位（需求 8.4）

---

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["2.1", "2.2"] },
    { "id": 1, "tasks": ["2.3", "3.1"] },
    { "id": 2, "tasks": ["3.2", "3.3", "4.1"] },
    { "id": 3, "tasks": ["3.4", "3.5", "3.6", "4.2", "4.3"] },
    { "id": 4, "tasks": ["4.4", "4.5", "4.6", "5.1"] },
    { "id": 5, "tasks": ["5.2", "5.3"] },
    { "id": 6, "tasks": ["5.4", "5.5", "5.6", "7.1"] },
    { "id": 7, "tasks": ["5.7", "5.8", "5.9", "7.2", "8.1"] },
    { "id": 8, "tasks": ["7.3", "7.4", "8.2", "8.3", "8.4", "9.1"] },
    { "id": 9, "tasks": ["7.5", "8.5", "8.6", "9.2", "9.3", "9.4"] },
    { "id": 10, "tasks": ["9.5", "9.6", "9.7", "9.10", "12.1"] },
    { "id": 11, "tasks": ["9.8", "9.9", "9.11", "9.12", "11.1", "12.2"] },
    { "id": 12, "tasks": ["11.2", "11.3", "11.4"] },
    { "id": 13, "tasks": ["11.5", "11.6"] },
    { "id": 14, "tasks": ["13.1", "13.2"] }
  ]
}
```
