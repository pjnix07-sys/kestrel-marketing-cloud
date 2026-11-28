-- Phase 3 R1: real workspace (action log, ingestion cursors, send status, send idempotency).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS seq bigserial;
ALTER TABLE events ADD COLUMN IF NOT EXISTS seq bigserial;
CREATE INDEX IF NOT EXISTS orders_ws_seq ON orders(workspace_id, seq);
CREATE INDEX IF NOT EXISTS events_ws_seq ON events(workspace_id, seq);
CREATE INDEX IF NOT EXISTS events_ws_profile ON events(workspace_id, profile_id);
CREATE INDEX IF NOT EXISTS orders_ws_profile ON orders(workspace_id, profile_id);
CREATE INDEX IF NOT EXISTS sends_ws_provider ON sends(workspace_id, provider_id);
CREATE TABLE IF NOT EXISTS actions(workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, seq bigint NOT NULL, type text NOT NULL, payload jsonb NOT NULL DEFAULT '{}', at jsonb, actor text, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id, seq));
CREATE TABLE IF NOT EXISTS send_events(id bigserial PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, send_id uuid NOT NULL, status text NOT NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS send_events_ws ON send_events(workspace_id, id);
CREATE TABLE IF NOT EXISTS send_batches(workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, batch_id text NOT NULL, status text NOT NULL DEFAULT 'running', result jsonb, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id, batch_id));
