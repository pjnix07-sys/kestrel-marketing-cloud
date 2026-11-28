-- Phase 5 lane I: image assets for real workspaces. Only the verified bytes live here; names, tags, alt text, rights and focal
-- points are catalog actions in the workspace's action log. mime is set by the server from the file's magic bytes, never from the client.
CREATE TABLE IF NOT EXISTS assets(
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  mime text NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/webp','image/gif')),
  width int NOT NULL, height int NOT NULL, size int NOT NULL,
  name text, sha256 text NOT NULL, data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assets_ws ON assets(workspace_id, created_at);
