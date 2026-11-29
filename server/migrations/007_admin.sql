-- Phase 7 wave 2 lane W6: customer view (identity links, notes), admin (custom roles, IP allowlist, people/SSO model, retention),
-- and connections and data (error queue, webhook inspector, per-connector settings, data model, import templates).
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS ip_allowlist text[] NOT NULL DEFAULT '{}';
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS retention jsonb NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS custom_roles(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL, perms text[] NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(workspace_id, name)
);
ALTER TABLE tokens ADD COLUMN IF NOT EXISTS custom_role_id uuid REFERENCES custom_roles(id) ON DELETE SET NULL;
-- The SSO-ready people model: a person is known by email and, once an identity provider is wired, by (idp_provider, idp_subject).
CREATE TABLE IF NOT EXISTS people(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email text NOT NULL, name text, role text NOT NULL DEFAULT 'viewer', custom_role_id uuid REFERENCES custom_roles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'invited', idp_provider text, idp_subject text, created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS people_ws_email ON people(workspace_id, lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS people_idp ON people(workspace_id, idp_provider, idp_subject) WHERE idp_subject IS NOT NULL;
-- Small keyed documents: field maps, sync schedules, data model definitions, CSV import templates, SSO settings, limits.
CREATE TABLE IF NOT EXISTS admin_docs(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, kind text NOT NULL, key text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}', updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id, kind, key)
);
CREATE TABLE IF NOT EXISTS identity_links(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  keep_id uuid NOT NULL, merged_id uuid NOT NULL, snapshot jsonb NOT NULL, actor text, at timestamptz NOT NULL DEFAULT now(), undone_at timestamptz
);
CREATE INDEX IF NOT EXISTS identity_links_ws ON identity_links(workspace_id, keep_id);
CREATE TABLE IF NOT EXISTS profile_notes(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL, body text NOT NULL, actor text, at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS profile_notes_ws ON profile_notes(workspace_id, profile_id);
CREATE TABLE IF NOT EXISTS ingest_errors(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source text NOT NULL, kind text NOT NULL, message text NOT NULL, payload jsonb NOT NULL DEFAULT '{}',
  state text NOT NULL DEFAULT 'open', retries int NOT NULL DEFAULT 0, at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS ingest_errors_ws ON ingest_errors(workspace_id, state, at DESC);
CREATE TABLE IF NOT EXISTS webhook_inbox(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL, verified boolean NOT NULL, status int NOT NULL, headers jsonb NOT NULL DEFAULT '{}', payload jsonb NOT NULL DEFAULT '{}', at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_inbox_ws ON webhook_inbox(workspace_id, at DESC);
