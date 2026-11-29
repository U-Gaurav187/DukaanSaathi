\set ON_ERROR_STOP on

-- Stable client-generated customer IDs let a newly-created offline customer be
-- referenced by subsequent offline ledger writes and sync idempotently.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS client_id UUID;
CREATE UNIQUE INDEX IF NOT EXISTS customers_shop_client_id_unique
  ON customers(shop_id,client_id) WHERE client_id IS NOT NULL;
