-- Phase 9 lane P9E: the last discovered schema of a source (fields, types, suggested key and cursor), so Sources can show it without reading the feed again.
-- The feed address and any API key live in connections.secret_enc (encrypted); nothing here holds a credential.
CREATE TABLE IF NOT EXISTS source_schema(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, connection_id text NOT NULL, stream text NOT NULL DEFAULT 'records',
  fields jsonb NOT NULL DEFAULT '[]', primary_key text, cursor text, rows_seen int NOT NULL DEFAULT 0, discovered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, connection_id, stream)
);
