-- Phase 8 lane P8D: the data model, source mappings and cursors, sync runs, contracts, quarantine columns, identity rules, destinations.
-- Records of custom objects live in one table (jsonb) on purpose: no per-object DDL, simple and backup-friendly.
CREATE TABLE IF NOT EXISTS data_objects(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, key text NOT NULL, name text NOT NULL, kind text NOT NULL DEFAULT 'custom',
  primary_key text NOT NULL DEFAULT 'id', description text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'published', version int NOT NULL DEFAULT 1,
  PRIMARY KEY(workspace_id, key)
);
CREATE TABLE IF NOT EXISTS data_fields(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, object_key text NOT NULL, key text NOT NULL, name text NOT NULL, type text NOT NULL,
  required boolean NOT NULL DEFAULT false, enum jsonb, ref_object text, description text NOT NULL DEFAULT '',
  label text NOT NULL DEFAULT 'unreviewed', purposes text[] NOT NULL DEFAULT '{}', source_ref text, status text NOT NULL DEFAULT 'published',
  PRIMARY KEY(workspace_id, object_key, key)
);
CREATE TABLE IF NOT EXISTS data_relations(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, id text NOT NULL, from_object text NOT NULL, to_object text NOT NULL,
  from_field text NOT NULL, to_field text NOT NULL, cardinality text NOT NULL, label text NOT NULL DEFAULT '', PRIMARY KEY(workspace_id, id)
);
CREATE TABLE IF NOT EXISTS model_versions(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, version int NOT NULL, definition jsonb NOT NULL, diff jsonb NOT NULL DEFAULT '{}',
  actor text, at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id, version)
);
CREATE TABLE IF NOT EXISTS object_records(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, object_key text NOT NULL, pk text NOT NULL, data jsonb NOT NULL DEFAULT '{}',
  source text, updated_at timestamptz NOT NULL DEFAULT now(), raw jsonb, PRIMARY KEY(workspace_id, object_key, pk)
);
CREATE INDEX IF NOT EXISTS object_records_data ON object_records USING gin(data);
CREATE TABLE IF NOT EXISTS source_mappings(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, connection_id text NOT NULL, stream text NOT NULL, target_object text NOT NULL,
  mapping jsonb NOT NULL DEFAULT '[]', policy jsonb NOT NULL DEFAULT '{}', version int NOT NULL DEFAULT 1, status text NOT NULL DEFAULT 'live', updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, connection_id, stream)
);
CREATE TABLE IF NOT EXISTS source_state(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, connection_id text NOT NULL, stream text NOT NULL, state jsonb NOT NULL DEFAULT '{}',
  phase text NOT NULL DEFAULT 'backfill', updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id, connection_id, stream)
);
CREATE TABLE IF NOT EXISTS sync_runs(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, connection_id text NOT NULL, stream text NOT NULL,
  trigger text NOT NULL DEFAULT 'manual', mode text NOT NULL DEFAULT 'incremental', started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
  status text NOT NULL DEFAULT 'Running', counts jsonb NOT NULL DEFAULT '{}', state_before jsonb, state_after jsonb, error text, wait_until timestamptz
);
CREATE INDEX IF NOT EXISTS sync_runs_ws ON sync_runs(workspace_id, connection_id, started_at DESC);
CREATE TABLE IF NOT EXISTS contracts(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, subject text NOT NULL, subject_kind text NOT NULL DEFAULT 'source',
  rules jsonb NOT NULL DEFAULT '{}', enforcement text NOT NULL DEFAULT 'quarantine', version int NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, subject)
);
CREATE TABLE IF NOT EXISTS contract_stats(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, subject text NOT NULL, rule text NOT NULL, day date NOT NULL DEFAULT current_date, n int NOT NULL DEFAULT 0,
  PRIMARY KEY(workspace_id, subject, rule, day)
);
-- the reject queue generalises the existing error queue (ingest_errors)
ALTER TABLE ingest_errors ADD COLUMN IF NOT EXISTS object text;
ALTER TABLE ingest_errors ADD COLUMN IF NOT EXISTS stream text;
ALTER TABLE ingest_errors ADD COLUMN IF NOT EXISTS row jsonb;
ALTER TABLE ingest_errors ADD COLUMN IF NOT EXISTS reasons jsonb;
ALTER TABLE ingest_errors ADD COLUMN IF NOT EXISTS run_id uuid;
CREATE TABLE IF NOT EXISTS identity_rules(
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, rules jsonb NOT NULL, policy jsonb NOT NULL DEFAULT '{}', version int NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS destinations(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, name text NOT NULL, kind text NOT NULL, config jsonb NOT NULL DEFAULT '{}',
  purpose text NOT NULL, fields text[] NOT NULL DEFAULT '{}', schedule text NOT NULL DEFAULT 'manual', status text NOT NULL DEFAULT 'active', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS destination_state(
  destination_id uuid PRIMARY KEY REFERENCES destinations(id) ON DELETE CASCADE, members text[] NOT NULL DEFAULT '{}', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS destination_runs(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL, destination_id uuid NOT NULL REFERENCES destinations(id) ON DELETE CASCADE, started_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL, counts jsonb NOT NULL DEFAULT '{}', rejects jsonb NOT NULL DEFAULT '[]', error text
);
