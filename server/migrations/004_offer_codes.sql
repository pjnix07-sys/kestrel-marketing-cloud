-- Phase 4 lane B: offer codes (one shared code or one per person), where they live (Shopify price rule or here only),
-- and the discount codes and amounts on orders so redemptions can be counted.
CREATE TABLE IF NOT EXISTS offer_codes(workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, offer_id text NOT NULL, code text NOT NULL, kind text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id, code));
CREATE INDEX IF NOT EXISTS offer_codes_offer ON offer_codes(workspace_id, offer_id, code);
CREATE TABLE IF NOT EXISTS offer_batches(workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, offer_id text NOT NULL, mode text NOT NULL, spec jsonb NOT NULL DEFAULT '{}', total int NOT NULL DEFAULT 0, shopify_rule_id text, shopify_status text, shopify_error text, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id, offer_id));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_codes text[] NOT NULL DEFAULT '{}';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_total numeric NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS orders_ws_dcodes ON orders USING gin(discount_codes);
