-- Phase 7 lane N3: scoped API keys and outbound webhooks. Keys are stored as a SHA-256 hash plus a short prefix and shown once.
-- Webhook signing secrets must be readable to sign, so they are stored encrypted (AES-GCM with SECRET_KEY), never in clear.
CREATE TABLE IF NOT EXISTS api_keys(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  label text NOT NULL, prefix text NOT NULL, hash text NOT NULL UNIQUE, scopes text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz, expires_at timestamptz, revoked_at timestamptz, rolled_to uuid
);
CREATE INDEX IF NOT EXISTS api_keys_ws ON api_keys(workspace_id);
CREATE TABLE IF NOT EXISTS webhook_endpoints(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  url text NOT NULL, description text, events text[] NOT NULL, enabled boolean NOT NULL DEFAULT true,
  secret_enc bytea NOT NULL, secret_prev_enc bytea, secret_prev_expires timestamptz, secret_hint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_endpoints_ws ON webhook_endpoints(workspace_id);
CREATE TABLE IF NOT EXISTS webhook_deliveries(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  endpoint_id uuid NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  event_id uuid NOT NULL, event_type text NOT NULL, payload jsonb NOT NULL, test boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending', attempts int NOT NULL DEFAULT 0, next_retry_at timestamptz,
  last_status int, last_error text, last_response text, last_signature text, resends int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), delivered_at timestamptz, last_attempt_at timestamptz
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_ws ON webhook_deliveries(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS webhook_deliveries_due ON webhook_deliveries(next_retry_at) WHERE status = 'pending';
