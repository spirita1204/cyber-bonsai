# Requirements Document

## Introduction

賽博盆栽（Cyber Bonsai）是一款以資安日誌（Security Logs）為核心驅動力的 AI 虛擬生態系互動體驗。系統將真實資安日誌資料轉化為虛擬盆栽的生長能量，透過賽博龐克美學呈現資安狀態的視覺化。不同類型的日誌事件（正常流量、攻擊事件、異常行為）對盆栽的生長、健康與型態產生不同影響，創造一種兼具美感與實用性的資安監控體驗。

---

## Glossary

- **Bonsai**：虛擬賽博盆栽實體，代表一個受監控環境的整體資安狀態
- **Log_Ingestion_Engine**：負責接收、解析並分類資安日誌的處理引擎
- **Log_Classifier**：分析日誌內容並判定其類型（正常、攻擊、異常）的分類器
- **Growth_Engine**：根據日誌能量計算盆栽生長狀態的核心模組
- **Vitality**：盆栽的活力值，範圍為 0–100，代表當前健康程度
- **Growth_Stage**：盆栽的成長階段，分為：幼苗（Seedling）、成長（Growing）、成熟（Mature）、衰老（Withering）
- **Energy_Unit**：日誌轉化後的能量單位，作為盆栽生長的燃料
- **Log_Event**：一筆已解析的資安日誌事件，包含時間戳記、來源 IP、事件類型與嚴重度
- **Attack_Event**：被判定為攻擊行為的日誌事件（如 SQL Injection、DDoS、暴力破解）
- **Anomaly_Event**：被判定為異常行為但非明確攻擊的日誌事件
- **Normal_Event**：被判定為正常流量的日誌事件
- **Renderer**：負責將盆栽狀態轉換為賽博龐克視覺呈現的渲染模組
- **Dashboard**：展示盆栽狀態與資安統計資訊的主介面
- **Notification_System**：在特定閾值觸發時發送警示的通知模組

---

## Requirements

### 需求 1：資安日誌接收與解析

**使用者故事：** 作為資安分析師，我希望系統能自動接收並解析各種格式的資安日誌，以便讓盆栽能即時反映當前的資安狀態。

#### 驗收條件

1. THE Log_Ingestion_Engine SHALL 接受 JSON、CEF（Common Event Format）與 Syslog 三種格式的日誌輸入。
2. WHEN 一筆日誌被提交至 Log_Ingestion_Engine，THE Log_Ingestion_Engine SHALL 在 500 毫秒內完成解析並產生對應的 Log_Event。
3. IF 提交的日誌格式不符合任何已支援格式，THEN THE Log_Ingestion_Engine SHALL 回傳包含錯誤原因的錯誤回應並拒絕該筆資料。
4. THE Log_Ingestion_Engine SHALL 從每筆日誌中擷取以下四個必要欄位：時間戳記、來源 IP、事件類型、嚴重度。
5. IF 日誌中的時間戳記格式無效，THEN THE Log_Ingestion_Engine SHALL 以系統接收時間作為替代時間戳記，並在該 Log_Event 上設置 `timestamp_corrected` 旗標為 true。
6. IF 批次提交的日誌數量超過 1000 筆，THEN THE Log_Ingestion_Engine SHALL 拒絕整批資料並回傳包含超量原因的錯誤回應。
7. IF 一筆格式有效的日誌缺少任何必要欄位（時間戳記、來源 IP、事件類型、嚴重度）之一，THEN THE Log_Ingestion_Engine SHALL 拒絕該筆 Log_Event 並在錯誤回應中包含缺少的欄位名稱。

---

### 需求 2：日誌分類與能量轉換

**使用者故事：** 作為系統設計者，我希望不同類型的日誌對盆栽產生不同程度的影響，以便真實反映資安環境的多樣性。

嚴重度為 1–10 的整數（1 為最低，10 為最高）。

#### 驗收條件

1. WHEN 一筆 Log_Event 被產生，THE Log_Classifier SHALL 將其分類為 Normal_Event、Anomaly_Event 或 Attack_Event 之一。
2. THE Growth_Engine SHALL 將 Normal_Event 轉換為正向 Energy_Unit，能量值 = floor(5 - (severity - 1) × 4/9) Energy_Unit（嚴重度 1 = +5，嚴重度 10 = +1）。
3. THE Growth_Engine SHALL 將 Anomaly_Event 轉換為負向 Energy_Unit，能量值 = -floor(3 + (severity - 1) × 7/9) Energy_Unit（嚴重度 1 = -3，嚴重度 10 = -10）。
4. THE Growth_Engine SHALL 將 Attack_Event 轉換為強負向 Energy_Unit，能量值 = -floor(15 + (severity - 1) × 35/9) Energy_Unit（嚴重度 1 = -15，嚴重度 10 = -50）。
5. WHERE AI 分類功能已啟用，THE Log_Classifier SHALL 使用機器學習模型輔助分類，並提供分類信心分數（0.0–1.0）。
6. IF Log_Classifier 的分類信心分數低於 0.6，THEN THE Log_Classifier SHALL 將該 Log_Event 標記為「需人工審查」並暫存至待審清單；待審清單容量上限為 1000 筆，當清單已滿時以先進先出（FIFO）方式淘汰最舊項目。
7. WHEN 60 秒計時週期結束，THE Growth_Engine SHALL 計算累積 Energy_Unit 並更新 Bonsai 狀態。
8. IF Log_Classifier 無法完成分類（因錯誤或模型不可用），THEN THE Log_Classifier SHALL 將該 Log_Event 預設分類為 Normal_Event（嚴重度 1）並記錄分類失敗事件至系統錯誤日誌。

---

### 需求 3：盆栽生命週期與成長系統

**使用者故事：** 作為使用者，我希望盆栽有完整的生命週期概念，以便我能透過盆栽狀態直觀理解資安環境的長期健康趨勢。

#### 驗收條件

1. THE Growth_Engine SHALL 維護每株 Bonsai 的 Vitality 值，初始值為 50，範圍限制於 0 至 100。
2. WHEN 累積 Energy_Unit 為正值，THE Growth_Engine SHALL 按比例提升 Bonsai 的 Vitality，提升量 = min(10, floor(accumulated_positive_energy / 10)) 點（每次更新週期）。
3. WHEN 累積 Energy_Unit 為負值，THE Growth_Engine SHALL 按比例降低 Bonsai 的 Vitality，降低量 = min(20, floor(abs(accumulated_negative_energy) / 5)) 點（每次更新週期）。
4. THE Growth_Engine SHALL 依照以下優先順序維護 Bonsai 的 Growth_Stage：
   - IF Bonsai 存在時間 ≤ 7 天，THEN Growth_Stage = Growing（優先套用，無論 Vitality 為何）
   - ELSE Growth_Stage 依 Vitality 決定：Vitality 60–100 = Mature；Vitality 30–59 = Growing；Vitality 10–29 = Seedling；Vitality 0–9 = Withering
5. WHEN Bonsai 的 Growth_Stage 從任意階段轉變為 Withering，THE Growth_Engine SHALL 記錄轉變時間戳記與當時 Vitality 值，並觸發 Notification_System 發送警示，警示內容包含：當前 Vitality 值與轉變時間戳記。
6. IF Bonsai 的 Vitality 持續 24 小時維持在 0，THEN THE Growth_Engine SHALL 將 Bonsai 標記為「枯萎（Dead）」狀態並保留歷史記錄供分析。
7. THE Growth_Engine SHALL 記錄 Bonsai 的完整生長歷程，包含每次狀態變更的時間戳記與觸發原因。
8. WHEN Bonsai 被標記為 Dead，THE Growth_Engine SHALL 停止處理該 Bonsai 的 Energy_Unit 更新，並將其 Vitality 永久設為 0。

---

### 需求 4：賽博龐克視覺呈現

**使用者故事：** 作為使用者，我希望盆栽以賽博龐克風格的視覺效果呈現，以便提供沉浸式且美觀的資安監控體驗。

#### 驗收條件

1. THE Renderer SHALL 根據 Bonsai 的 Growth_Stage 與 Vitality 值渲染對應的視覺外觀，各階段具有明顯不同的視覺屬性：Seedling（稀疏枝葉、微弱光暈）、Growing（中等密度、中等光暈）、Mature（完整樹冠、明亮光暈）、Withering（下垂枝葉、極微弱光暈）。
2. THE Renderer SHALL 以霓虹燈色彩（青色、洋紅色、電光藍）作為盆栽健康狀態的視覺語言，顏色不透明度與 Vitality 線性對應：Vitality 0 = 10% 不透明度，Vitality 100 = 100% 不透明度。
3. WHEN 一筆 Attack_Event 被處理，THE Renderer SHALL 在 Bonsai 的視覺呈現中觸發持續 3 秒的受攻擊動畫效果（紅色閃爍與枝葉顫抖）；IF 新的 Attack_Event 在動畫播放期間到達，THEN THE Renderer SHALL 從頭重新播放該 3 秒動畫。
4. THE Renderer SHALL 在 Bonsai 的枝幹與葉片上疊加電路板紋路，電路板光暈強度與 Vitality 線性對應：Vitality 0 = 0% 亮度（不可見），Vitality 100 = 100% 亮度（最大光暈）。
5. WHILE Bonsai 處於 Mature Growth_Stage，THE Renderer SHALL 在盆栽周圍顯示流動的資料粒子效果。
6. THE Renderer SHALL 支援 2D Canvas 渲染模式，確保在主流瀏覽器（Chrome、Firefox、Safari 最新兩個主要版本）中正常顯示。
7. WHEN 使用者將游標懸停於 Bonsai 上，THE Renderer SHALL 顯示包含當前 Vitality、Growth_Stage 與最近 5 筆 Log_Event 摘要的工具提示（Tooltip）；IF Log_Event 總數少於 5 筆，THEN THE Renderer SHALL 顯示所有可用的 Log_Event 並以「最近 N 筆」標示實際數量。

---

### 需求 5：主控台介面（Dashboard）

**使用者故事：** 作為資安分析師，我希望有一個集中的主控台介面，以便同時監控盆栽狀態與詳細的資安統計資訊。

#### 驗收條件

1. THE Dashboard SHALL 在主視圖中同時顯示 Bonsai 的視覺渲染、Vitality 數值、Growth_Stage 標籤與最近 24 小時的 Energy_Unit 趨勢圖；趨勢圖資料每 60 秒刷新一次。
2. THE Dashboard SHALL 顯示過去 24 小時內各類型日誌事件的數量統計（Normal_Event、Anomaly_Event、Attack_Event 各自計數）。
3. WHEN 使用者點擊趨勢圖上的任意時間點，THE Dashboard SHALL 顯示該時間點前後 5 分鐘內的 Log_Event 清單；IF 所選 ±5 分鐘時間範圍內無 Log_Event，THEN THE Dashboard SHALL 顯示「該時段無日誌事件」訊息。
4. THE Dashboard SHALL 提供可搜尋的日誌事件清單，支援依類型、時間範圍與來源 IP 進行篩選。
5. THE Dashboard SHALL 在頁面頂部以色彩條帶顯示目前整體資安狀態：綠色（Vitality > 60）、黃色（Vitality 30–60，含端點）、紅色（Vitality < 30）。（Vitality = 60 顯示綠色；Vitality = 30 顯示黃色）
6. WHEN Dashboard 初次載入完成，THE Dashboard SHALL 已在 3 秒內完成渲染，定義「完整介面」為：Bonsai 視覺渲染、Vitality 數值、Growth_Stage 標籤、趨勢圖與事件統計均已顯示。

---

### 需求 6：通知與警示系統

**使用者故事：** 作為資安分析師，我希望在資安狀態惡化時能即時收到通知，以便快速做出應對。

#### 驗收條件

1. WHEN Bonsai 的 Vitality 降至 30 以下（每次從 30 以上回升後再次穿越閾值均重新觸發），THE Notification_System SHALL 發送「黃色警示」通知，包含當前 Vitality 值與觸發警示的 Log_Event 摘要（時間戳記、來源 IP、事件類型、嚴重度）。
2. WHEN Bonsai 的 Vitality 降至 10 以下（每次從 10 以上回升後再次穿越閾值均重新觸發），THE Notification_System SHALL 發送「紅色警示」通知，包含當前 Vitality 值、觸發警示的 Log_Event 摘要（時間戳記、來源 IP、事件類型、嚴重度）與過去 1 小時的 Attack_Event 清單。
3. IF 使用者已設定 Webhook 端點，THEN THE Notification_System SHALL 以 HTTP POST 請求將警示資料發送至該端點，格式為 JSON。
4. THE Notification_System SHALL 在 Dashboard 內顯示警示歷史記錄，保留最近 100 筆警示。
5. WHILE Bonsai 處於 Withering Growth_Stage，THE Notification_System SHALL 每 30 分鐘重複發送狀態提醒通知，直至 Vitality 回升至 30 以上。
6. THE Notification_System SHALL 支援警示靜音功能，使用者可設定 1 小時、4 小時或 8 小時的靜音期間；靜音期間將抑制所有通知類型，包含重複性的 Withering 提醒。
7. IF THE Notification_System 發送 Webhook POST 失敗（非 2xx 回應或逾時超過 10 秒），THEN THE Notification_System SHALL 以 30 秒間隔重試最多 3 次；若所有重試均失敗，THE Notification_System SHALL 將傳遞失敗記錄至 Dashboard 警示歷史。

---

### 需求 7：多盆栽管理

**使用者故事：** 作為企業資安管理員，我希望能同時管理多株盆栽，以便監控不同系統或環境的資安狀態。

#### 驗收條件

1. THE Dashboard SHALL 支援同時管理最多 20 株 Bonsai，每株對應一個獨立的監控環境。
2. THE Growth_Engine SHALL 確保各 Bonsai 的 Energy_Unit 計算與狀態更新完全獨立，互不影響；「完全獨立」意指：提交至 Bonsai A 的 Log_Event 不得影響任何其他 Bonsai 的 Vitality、Growth_Stage 或 Energy_Unit 累積器。
3. WHEN 使用者建立新 Bonsai，THE Growth_Engine SHALL 為其分配唯一識別碼並以初始 Vitality 50、Growth_Stage Seedling 進行初始化。
4. THE Dashboard SHALL 在多盆栽概覽視圖中以縮圖方式同時顯示所有 Bonsai，並以色彩邊框標示各自的 Vitality 狀態：綠色邊框（Vitality > 60）、黃色邊框（Vitality 30–60）、紅色邊框（Vitality < 30）。
5. IF 使用者嘗試建立第 21 株 Bonsai，THEN THE Dashboard SHALL 顯示錯誤訊息：「已達 Bonsai 數量上限（20 株），請先刪除現有 Bonsai 後再建立新的。」並阻止建立操作。
6. WHEN 使用者刪除一株 Bonsai，THE Dashboard SHALL 要求使用者確認刪除操作；確認後 THE Growth_Engine SHALL 停止該 Bonsai 的所有狀態更新，並將其歷史記錄標記為「已封存」保留 90 天。

---

### 需求 8：資料持久化與歷史分析

**使用者故事：** 作為資安分析師，我希望系統能保存歷史資料，以便進行長期資安趨勢分析。

#### 驗收條件

1. THE Growth_Engine SHALL 將每株 Bonsai 的狀態變更記錄持久化儲存，至少保留 90 天的歷史資料；「狀態變更記錄」包含：每次變更事件的 Vitality 值、Growth_Stage、時間戳記與觸發原因。
2. THE Log_Ingestion_Engine SHALL 將所有已接收的 Log_Event 持久化儲存，至少保留 30 天的原始日誌資料。
3. WHEN 使用者選擇歷史趨勢圖時間範圍，THE Dashboard SHALL 在 2 秒內渲染完成該趨勢圖，支援以 1 天、7 天、30 天為單位；Y 軸為 Vitality（0–100），X 軸為時間。
4. WHEN 使用者匯出資料，THE Dashboard SHALL 將指定時間範圍內的 Log_Event 資料以 CSV 格式提供下載，並於 10 秒內完成；每次匯出請求的最大時間範圍為 30 天。
5. IF 儲存空間使用率超過 80%，THEN THE Growth_Engine SHALL 觸發警示通知管理員。
6. IF 儲存空間使用率超過 90%，THEN THE Growth_Engine SHALL 暫停新 Log_Event 的持久化，直至使用率降至 70% 以下。
7. WHEN 儲存空間使用率降至 70% 以下，THE Growth_Engine SHALL 自動恢復新 Log_Event 的持久化並通知管理員恢復正常。
