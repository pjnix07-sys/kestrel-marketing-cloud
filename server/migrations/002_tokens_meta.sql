ALTER TABLE tokens ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE tokens ADD COLUMN IF NOT EXISTS label text;
CREATE UNIQUE INDEX IF NOT EXISTS tokens_id ON tokens(id);
UPDATE tokens SET label = CASE WHEN role = 'owner' THEN 'Workspace owner' ELSE initcap(role) END WHERE label IS NULL;
