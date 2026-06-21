-- =============================================================
-- Cyber Bonsai — Initial Schema Migration
-- Migration: 001_initial_schema
-- Description: Creates all core tables for the Cyber Bonsai system.
--
-- Table creation order (respects foreign-key dependencies):
--   1. bonsai
--   2. bonsai_state_history
--   3. log_event
--   4. alert_record
--   5. storage_metadata
-- =============================================================

-- Enable uuid generation support (required for gen_random_uuid())
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -------------------------------------------------------------
-- 1. bonsai
--    Central entity representing a monitored environment.
--    Tracks vitality, growth stage, life-cycle timestamps and
--    accumulated energy counters.
--    Requirements: 3.7, 8.1
-- -------------------------------------------------------------
CREATE TABLE bonsai (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name                VARCHAR(100) NOT NULL,
  vitality            SMALLINT    NOT NULL DEFAULT 50
                                  CHECK (vitality >= 0 AND vitality <= 100),
  growth_stage        VARCHAR(10) NOT NULL DEFAULT 'Seedling',
  is_dead             BOOLEAN     NOT NULL DEFAULT FALSE,
  vitality0_since     TIMESTAMPTZ NULL,                        -- set when vitality first hits 0; cleared on recovery
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  archived_at         TIMESTAMPTZ NULL,                        -- set on soft-delete; history retained 90 days
  acc_positive_energy INTEGER     NOT NULL DEFAULT 0,          -- accumulated positive energy in current 60s cycle
  acc_negative_energy INTEGER     NOT NULL DEFAULT 0           -- accumulated negative energy in current 60s cycle (absolute value)
);

-- -------------------------------------------------------------
-- 2. bonsai_state_history
--    Append-only record of every Bonsai state change.
--    Enables 90-day historical trend queries.
--    Requirements: 3.7, 8.1
-- -------------------------------------------------------------
CREATE TABLE bonsai_state_history (
  id           BIGSERIAL   PRIMARY KEY,
  bonsai_id    UUID        NOT NULL REFERENCES bonsai(id),
  vitality     SMALLINT    NOT NULL,
  growth_stage VARCHAR(10) NOT NULL,
  triggered_by TEXT        NOT NULL,                           -- human-readable description of what caused the change
  changed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Composite index: efficient per-bonsai chronological queries (90-day TTL scans)
CREATE INDEX idx_bshistory_bonsai_time
  ON bonsai_state_history (bonsai_id, changed_at DESC);

-- -------------------------------------------------------------
-- 3. log_event
--    Persists every parsed and classified security log entry.
--    Retained for 30 days.
--    Requirements: 8.2
-- -------------------------------------------------------------
CREATE TABLE log_event (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  bonsai_id           UUID        NOT NULL REFERENCES bonsai(id),
  timestamp           TIMESTAMPTZ NOT NULL,
  timestamp_corrected BOOLEAN     NOT NULL DEFAULT FALSE,       -- true when original timestamp was invalid (req 1.5)
  source_ip           INET        NOT NULL,
  event_type          VARCHAR(100) NOT NULL,
  severity            SMALLINT    NOT NULL
                                  CHECK (severity >= 1 AND severity <= 10),
  classification      VARCHAR(10) NOT NULL,                    -- 'Normal' | 'Anomaly' | 'Attack'
  confidence          NUMERIC(3,2) NULL,                       -- AI model confidence score (0.00–1.00); NULL for rule-based
  requires_review     BOOLEAN     NOT NULL DEFAULT FALSE,       -- true when confidence < 0.6 (req 2.6)
  energy_unit         INTEGER     NOT NULL,                    -- calculated Energy_Unit contributed by this event
  raw_payload         TEXT        NOT NULL,
  received_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index: per-bonsai recency queries and 30-day TTL scans
CREATE INDEX idx_logevent_bonsai_time
  ON log_event (bonsai_id, received_at DESC);

-- Index: per-bonsai classification breakdown (event stats, dashboard)
CREATE INDEX idx_logevent_classification
  ON log_event (bonsai_id, classification, received_at DESC);

-- Index: source IP lookups (log search filter, req 5.4)
CREATE INDEX idx_logevent_source_ip
  ON log_event (source_ip);

-- -------------------------------------------------------------
-- 4. alert_record
--    Persists every triggered alert with Webhook delivery state.
--    Application layer enforces 100-record cap per bonsai.
--    Requirements: 6.4, 6.7
-- -------------------------------------------------------------
CREATE TABLE alert_record (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  bonsai_id      UUID        NOT NULL REFERENCES bonsai(id),
  level          VARCHAR(10) NOT NULL,                         -- 'yellow' | 'red' | 'withering'
  vitality       SMALLINT    NOT NULL,
  payload        JSONB       NOT NULL,                         -- full AlertPayload JSON
  webhook_status VARCHAR(10) NOT NULL DEFAULT 'pending',       -- 'pending' | 'sent' | 'failed'
  retry_count    SMALLINT    NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index: per-bonsai recency queries (alert history, 100-record cap enforcement)
CREATE INDEX idx_alert_bonsai_time
  ON alert_record (bonsai_id, created_at DESC);

-- -------------------------------------------------------------
-- 5. storage_metadata
--    Tracks periodic storage usage snapshots.
--    Used by the Growth_Engine to enforce pause/resume logic.
--    Requirements: 8.5, 8.6, 8.7
-- -------------------------------------------------------------
CREATE TABLE storage_metadata (
  id            SERIAL      PRIMARY KEY,
  checked_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  usage_percent NUMERIC(5,2) NOT NULL,                         -- e.g. 87.50 means 87.50%
  is_paused     BOOLEAN     NOT NULL DEFAULT FALSE             -- true when ingestion is paused due to >90% usage
);
