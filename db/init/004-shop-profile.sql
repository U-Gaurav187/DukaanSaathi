\set ON_ERROR_STOP on

-- Additional shop profile fields used on receipts and business reports.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS owner_name TEXT NOT NULL DEFAULT '' CHECK (length(owner_name) <= 80);
ALTER TABLE shops ADD COLUMN IF NOT EXISTS business_phone TEXT NOT NULL DEFAULT '' CHECK (length(business_phone) <= 20);
ALTER TABLE shops ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '' CHECK (length(address) <= 240);
ALTER TABLE shops ADD COLUMN IF NOT EXISTS gstin TEXT NOT NULL DEFAULT '' CHECK (gstin = '' OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');

GRANT UPDATE(name, owner_name, business_phone, address, gstin, updated_at) ON shops TO dukaan_app;

-- Fast shop-scoped lookup for the keyboard-wedge barcode scanners used at counters.
CREATE INDEX IF NOT EXISTS products_shop_sku_lookup_idx ON products(shop_id, lower(sku)) WHERE sku IS NOT NULL AND sku <> '' AND is_active;

-- Purchase history line lookups and customer balance pages.
CREATE INDEX IF NOT EXISTS purchase_items_shop_purchase_idx ON purchase_items(shop_id, purchase_id);

CREATE TABLE IF NOT EXISTS sales_order_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  sales_order_id UUID NOT NULL,
  receipt_no TEXT NOT NULL,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id,sales_order_id) REFERENCES sales_orders(shop_id,id),
  UNIQUE(shop_id,sales_order_id),
  UNIQUE(shop_id,receipt_no)
);
ALTER TABLE sales_order_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_order_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY sales_order_receipts_select ON sales_order_receipts FOR SELECT USING (shop_id=app_current_shop() AND app_is_member(shop_id));
CREATE POLICY sales_order_receipts_insert ON sales_order_receipts FOR INSERT WITH CHECK (shop_id=app_current_shop() AND app_is_member(shop_id) AND created_by=app_current_user());
GRANT SELECT, INSERT ON sales_order_receipts TO dukaan_app;

ALTER TABLE products ADD COLUMN IF NOT EXISTS client_id UUID;
CREATE UNIQUE INDEX IF NOT EXISTS products_shop_client_id_unique ON products(shop_id,client_id) WHERE client_id IS NOT NULL;
