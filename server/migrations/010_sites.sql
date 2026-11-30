-- P8-E: sites. A site's content lives in the logged action stream (site/publish, site/restore, site/unpublish, site/schedule, site/stage); the server keeps only
-- counters here: page views per site, path, day, source and test variant. No cookies, no visitor ids, no IP addresses are stored.
CREATE TABLE IF NOT EXISTS site_hits(
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, site text NOT NULL, path text NOT NULL, day date NOT NULL, source text NOT NULL DEFAULT '',
  variant text NOT NULL DEFAULT '', hits int NOT NULL DEFAULT 0, PRIMARY KEY(workspace_id, site, path, day, source, variant)
);
