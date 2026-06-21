/**
 * 賽博盆栽（Cyber Bonsai）後端共用 TypeScript 型別定義
 *
 * 此模組包含系統中所有共用的介面、型別與錯誤碼常數。
 */

// ============================================================
// Error Codes（錯誤碼常數）
// ============================================================

/**
 * 系統錯誤碼常數表
 */
export const ERROR_CODES = {
  /** 提交的日誌不符合任何支援的格式（JSON / CEF / Syslog） */
  INVALID_FORMAT: 'INVALID_FORMAT',
  /** 格式有效但缺少必要欄位 */
  MISSING_FIELDS: 'MISSING_FIELDS',
  /** 批次提交筆數超過 1000 筆上限 */
  BATCH_OVERFLOW: 'BATCH_OVERFLOW',
  /** 指定的 Bonsai ID 不存在 */
  BONSAI_NOT_FOUND: 'BONSAI_NOT_FOUND',
  /** 對已枯萎（Dead）的 Bonsai 進行操作 */
  BONSAI_DEAD: 'BONSAI_DEAD',
  /** 嘗試建立第 21 株 Bonsai，超出上限 */
  BONSAI_LIMIT_EXCEEDED: 'BONSAI_LIMIT_EXCEEDED',
  /** CSV 匯出請求的時間範圍超過 30 天 */
  EXPORT_RANGE_EXCEEDED: 'EXPORT_RANGE_EXCEEDED',
  /** 儲存空間使用率超過 90%，持久化已暫停 */
  STORAGE_PAUSED: 'STORAGE_PAUSED',
  /** ML 分類服務不可用，已降級為規則分類 */
  CLASSIFIER_UNAVAILABLE: 'CLASSIFIER_UNAVAILABLE',
} as const;

/**
 * 錯誤碼聯合型別，衍生自 ERROR_CODES 常數表
 */
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

// ============================================================
// Log Format（日誌格式型別）
// ============================================================

/**
 * 支援的日誌輸入格式
 * - `json`：標準 JSON 格式
 * - `cef`：Common Event Format
 * - `syslog`：RFC 5424 / BSD Syslog
 */
export type LogFormat = 'json' | 'cef' | 'syslog';

// ============================================================
// Classification（事件分類型別）
// ============================================================

/**
 * 日誌事件分類結果
 */
export type Classification = 'Normal' | 'Anomaly' | 'Attack';

// ============================================================
// Log Ingestion（日誌接收）
// ============================================================

/**
 * 已解析並驗證的資安日誌事件
 */
export interface LogEvent {
  /** 唯一識別碼（UUID） */
  readonly id: string;
  /** 所屬 Bonsai 的識別碼 */
  readonly bonsaiId: string;
  /** 日誌本身記錄的事件時間戳記 */
  readonly timestamp: Date;
  /**
   * 是否曾修正時間戳記
   * - `true`：原始日誌時間戳記無效，已以系統接收時間替代
   */
  readonly timestampCorrected: boolean;
  /** 來源 IP 位址（支援 IPv4 與 IPv6） */
  readonly sourceIp: string;
  /** 事件類型描述（例如：SQL_INJECTION、DDoS） */
  readonly eventType: string;
  /**
   * 嚴重度，範圍 1–10
   * - 1：最低嚴重度
   * - 10：最高嚴重度
   */
  readonly severity: number;
  /** 原始日誌字串內容 */
  readonly rawPayload: string;
  /** 系統實際接收此日誌的時間（伺服器端時間） */
  readonly receivedAt: Date;
}

/**
 * 日誌接收失敗的錯誤描述
 */
export interface IngestionError {
  /** 錯誤碼，限定於接收階段可能發生的錯誤類型 */
  readonly code: 'INVALID_FORMAT' | 'MISSING_FIELDS' | 'BATCH_OVERFLOW';
  /** 人類可讀的錯誤說明 */
  readonly message: string;
  /**
   * 缺少的必要欄位名稱清單
   * - 僅在 `code === 'MISSING_FIELDS'` 時存在
   */
  readonly missingFields?: string[];
}

/**
 * 批次提交的處理結果
 */
export interface BatchResult {
  /** 成功接收並解析的 LogEvent 清單 */
  readonly accepted: LogEvent[];
  /** 被拒絕的錯誤描述清單 */
  readonly rejected: IngestionError[];
}

/**
 * Parser 輸出的中間型別，代表從原始日誌中擷取的正規化資料
 * 各欄位均為可選，由 engine 層進行欄位完整性驗證
 */
export interface NormalizedLog {
  /** 解析出的事件時間戳記（可能無效或缺失） */
  timestamp?: Date;
  /** 解析出的來源 IP */
  sourceIp?: string;
  /** 解析出的事件類型 */
  eventType?: string;
  /**
   * 解析出的嚴重度（1–10）
   */
  severity?: number;
  /** 原始日誌字串，供後續追蹤與儲存使用 */
  rawPayload: string;
}

// ============================================================
// Classification（分類）
// ============================================================

/**
 * 已分類的日誌事件，包含分類結果、信心分數與能量單位
 */
export interface ClassifiedEvent {
  /** 對應的原始日誌事件 */
  readonly logEvent: LogEvent;
  /** 分類結果 */
  readonly classification: Classification;
  /**
   * 分類信心分數，範圍 0.0–1.0
   * - 由 AI 模型提供；規則分類固定為 1.0
   */
  readonly confidence: number;
  /**
   * 是否需要人工審查
   * - `true`：信心分數 < 0.6
   */
  readonly requiresReview: boolean;
  /**
   * 轉換後的能量單位（Energy_Unit）
   * - Normal：正整數
   * - Anomaly / Attack：負整數
   */
  readonly energyUnit: number;
}

/**
 * 待人工審查佇列項目（容量 1000，FIFO）
 */
export interface ReviewQueueItem {
  /** 待審查的日誌事件 */
  readonly logEvent: LogEvent;
  /** 系統自動產生的初步分類 */
  readonly classification: Classification;
  /**
   * 分類信心分數，必然 < 0.6（觸發審查條件）
   */
  readonly confidence: number;
  /** 加入佇列的時間 */
  readonly enqueuedAt: Date;
}

// ============================================================
// Bonsai（盆栽狀態）
// ============================================================

/**
 * Bonsai 成長階段聯合型別
 * - `Seedling`：幼苗（初始或低活力）
 * - `Growing`：成長中（年齡 ≤ 7 天，或 Vitality 30–59）
 * - `Mature`：成熟（Vitality 60–100）
 * - `Withering`：衰老（Vitality 0–9）
 */
export type GrowthStage = 'Seedling' | 'Growing' | 'Mature' | 'Withering';

/**
 * Bonsai 完整狀態（用於 Growth_Engine 內部計算與持久化）
 */
export interface BonsaiState {
  /** 唯一識別碼（UUID） */
  readonly id: string;
  /** 使用者設定的 Bonsai 名稱 */
  readonly name: string;
  /**
   * 當前活力值，範圍 0–100
   * - 初始值為 50
   */
  vitality: number;
  /** 當前成長階段 */
  growthStage: GrowthStage;
  /**
   * 是否已枯萎（Dead）
   * - `true`：Vitality 持續 24 小時為 0，Bonsai 已死亡
   */
  isDead: boolean;
  /** Bonsai 建立時間 */
  readonly createdAt: Date;
  /**
   * Vitality 首次歸零的時間
   * - `null`：目前 Vitality > 0，或尚未發生歸零
   * - 用於判斷是否持續 24 小時為 0（Dead 條件）
   */
  vitality0Since: Date | null;
  /**
   * 當前週期累積的正向能量（來自 Normal_Event）
   * 每次 60 秒週期結束後重置為 0
   */
  accumulatedPositiveEnergy: number;
  /**
   * 當前週期累積的負向能量絕對值（來自 Anomaly / Attack Event）
   * 每次 60 秒週期結束後重置為 0
   */
  accumulatedNegativeEnergy: number;
}

/**
 * Bonsai 摘要資訊（用於多盆栽清單視圖）
 */
export interface BonsaiSummary {
  /** 唯一識別碼（UUID） */
  readonly id: string;
  /** Bonsai 名稱 */
  readonly name: string;
  /** 當前活力值 */
  readonly vitality: number;
  /** 當前成長階段 */
  readonly growthStage: GrowthStage;
  /** 是否已枯萎 */
  readonly isDead: boolean;
  /** 建立時間 */
  readonly createdAt: Date;
  /**
   * 封存時間
   * - `null`：Bonsai 仍在使用中
   * - 非 null：Bonsai 已被刪除，歷史記錄保留 90 天
   */
  readonly archivedAt: Date | null;
}

/**
 * Bonsai 狀態變更記錄（持久化至 bonsai_state_history）
 */
export interface BonsaiStateChange {
  /** 所屬 Bonsai 的識別碼 */
  readonly bonsaiId: string;
  /** 變更前的狀態片段（僅包含實際改變的欄位） */
  readonly previousState: Partial<BonsaiState>;
  /** 變更後的狀態片段（僅包含實際改變的欄位） */
  readonly newState: Partial<BonsaiState>;
  /** 觸發此次狀態變更的原因描述（例如：「60s energy cycle」、「manual delete」） */
  readonly triggeredBy: string;
  /** 狀態變更發生的時間 */
  readonly changedAt: Date;
}

// ============================================================
// Notifications（通知與警示）
// ============================================================

/**
 * Log_Event 的精簡摘要，用於警示 Payload 中避免傳送過多資料
 */
export interface LogEventSummary {
  /** Log_Event 唯一識別碼 */
  readonly id: string;
  /** 事件時間戳記 */
  readonly timestamp: Date;
  /** 來源 IP */
  readonly sourceIp: string;
  /** 事件類型 */
  readonly eventType: string;
  /**
   * 嚴重度（1–10）
   */
  readonly severity: number;
  /** 分類結果 */
  readonly classification: Classification;
}

/**
 * 警示通知的 Payload，發送至 Webhook 端點或 Dashboard
 */
export interface AlertPayload {
  /**
   * 警示等級
   * - `yellow`：Vitality 跌破 30
   * - `red`：Vitality 跌破 10
   */
  readonly level: 'yellow' | 'red';
  /** 觸發警示的 Bonsai 識別碼 */
  readonly bonsaiId: string;
  /** 觸發警示時的 Vitality 值 */
  readonly vitality: number;
  /** 觸發此次警示的 Log_Event 摘要 */
  readonly triggeringEvent: LogEventSummary;
  /**
   * 紅色警示專屬：過去 1 小時內的 Attack_Event 清單
   * - 僅在 `level === 'red'` 時存在
   */
  readonly recentAttacks?: LogEventSummary[];
  /** 警示產生的時間戳記 */
  readonly timestamp: Date;
}

/**
 * 警示歷史記錄（持久化，保留最近 100 筆）
 */
export interface AlertRecord {
  /** 唯一識別碼（UUID） */
  readonly id: string;
  /** 完整警示 Payload */
  readonly payload: AlertPayload;
  /**
   * Webhook 傳送狀態
   * - `pending`：尚未嘗試發送
   * - `sent`：成功發送（收到 2xx）
   * - `failed`：重試 3 次後仍失敗
   */
  webhookStatus: 'pending' | 'sent' | 'failed';
  /**
   * 已重試次數（最多 3 次）
   */
  retryCount: number;
  /** 警示記錄建立時間 */
  readonly createdAt: Date;
}

// ============================================================
// Dashboard API（儀表板 API）
// ============================================================

/**
 * 日誌事件搜尋查詢條件
 */
export interface LogSearchQuery {
  /** 查詢目標 Bonsai 的識別碼（必填） */
  readonly bonsaiId: string;
  /** 篩選事件分類（選填） */
  readonly type?: Classification;
  /** 時間範圍起始（選填） */
  readonly from?: Date;
  /** 時間範圍結束（選填） */
  readonly to?: Date;
  /** 篩選來源 IP（選填） */
  readonly sourceIp?: string;
}

/**
 * 指定時間區間的事件統計數量
 */
export interface EventStats {
  /** 正常事件數量 */
  readonly normalCount: number;
  /** 異常事件數量 */
  readonly anomalyCount: number;
  /** 攻擊事件數量 */
  readonly attackCount: number;
  /** 統計時間範圍（小時） */
  readonly periodHours: number;
}

/**
 * Vitality 歷史趨勢資料
 */
export interface TrendData {
  /**
   * 趨勢資料點清單
   * - 每個資料點包含時間戳記與當時 Vitality 值
   */
  readonly points: ReadonlyArray<{ readonly timestamp: Date; readonly vitality: number }>;
  /**
   * 查詢的時間範圍
   * - `1d`：最近 1 天
   * - `7d`：最近 7 天
   * - `30d`：最近 30 天
   */
  readonly range: '1d' | '7d' | '30d';
}
