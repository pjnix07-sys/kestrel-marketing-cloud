-- P8-C: forms. A form's definition lives in the logged action stream (form/publish, form/close, form/restore); `forms` is the server's derived,
-- re-validated copy (rebuilt whenever the newest action for the form changes). Submissions, view counters and field counters are server data.
CREATE TABLE IF NOT EXISTS forms(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, id text NOT NULL, slug text NOT NULL, version int NOT NULL DEFAULT 1,
  definition jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'live', action_seq bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, id)
);
CREATE INDEX IF NOT EXISTS forms_ws_slug ON forms(workspace_id, slug);
CREATE TABLE IF NOT EXISTS form_submissions(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, form_id text NOT NULL, form_version int NOT NULL,
  profile_id uuid, email_norm text, answers jsonb NOT NULL DEFAULT '{}', hidden jsonb NOT NULL DEFAULT '{}', meta jsonb NOT NULL DEFAULT '{}', consent jsonb NOT NULL DEFAULT '{}',
  effects jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'new', spam_reason text, spam_score int NOT NULL DEFAULT 0, source text, nonce text, payload_hash text,
  ip_hash text, ua_hash text, at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS form_submissions_form ON form_submissions(workspace_id, form_id, at DESC);
CREATE INDEX IF NOT EXISTS form_submissions_profile ON form_submissions(workspace_id, profile_id) WHERE profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS form_submissions_email ON form_submissions(workspace_id, email_norm) WHERE email_norm IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS form_submissions_nonce ON form_submissions(workspace_id, nonce) WHERE nonce IS NOT NULL;
CREATE TABLE IF NOT EXISTS form_views(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, form_id text NOT NULL, day date NOT NULL, source text NOT NULL DEFAULT '', device text NOT NULL DEFAULT '',
  views int NOT NULL DEFAULT 0, uniques int NOT NULL DEFAULT 0, starts int NOT NULL DEFAULT 0, PRIMARY KEY(workspace_id, form_id, day, source, device)
);
CREATE TABLE IF NOT EXISTS form_visitors(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, form_id text NOT NULL, day date NOT NULL, vhash text NOT NULL, PRIMARY KEY(workspace_id, form_id, day, vhash)
);
CREATE TABLE IF NOT EXISTS form_field_stats(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, form_id text NOT NULL, field text NOT NULL, day date NOT NULL,
  reached int NOT NULL DEFAULT 0, filled int NOT NULL DEFAULT 0, errors int NOT NULL DEFAULT 0, ms bigint NOT NULL DEFAULT 0, PRIMARY KEY(workspace_id, form_id, field, day)
);
-- File uploads are metadata only in this release (name, type, size); the table is here so the next wave can add private storage without another migration.
CREATE TABLE IF NOT EXISTS form_files(
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, submission_id uuid NOT NULL, field text NOT NULL,
  name text NOT NULL, mime text, bytes int, scan text NOT NULL DEFAULT 'not scanned', at timestamptz NOT NULL DEFAULT now()
);
-- Anonymous page views that carry a visitor id (kept only while the visitor has not identified themselves), merged into the person on submit.
CREATE INDEX IF NOT EXISTS events_anon_vid ON events(workspace_id, (props->>'vid')) WHERE profile_id IS NULL AND props ? 'vid';
