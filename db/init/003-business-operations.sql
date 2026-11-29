\set ON_ERROR_STOP on

-- Product catalogue, inventory, POS, purchases, expenses and reporting source data.
CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  sku TEXT,
  category TEXT NOT NULL DEFAULT 'General' CHECK (length(category) <= 80),
  unit TEXT NOT NULL DEFAULT 'piece' CHECK (unit IN ('piece','kg','g','litre','ml','pack','box','dozen','metre')),
  cost_price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (cost_price >= 0 AND cost_price <= 100000000),
  sell_price NUMERIC(12,2) NOT NULL CHECK (sell_price >= 0 AND sell_price <= 100000000),
  stock_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  reorder_level NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id)
);
CREATE UNIQUE INDEX products_shop_sku_unique ON products(shop_id, lower(sku)) WHERE sku IS NOT NULL AND sku <> '';
CREATE INDEX products_shop_name_idx ON products(shop_id, lower(name)) WHERE is_active;

CREATE TABLE inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  product_id UUID NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('opening','purchase','sale','adjustment-in','adjustment-out')),
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  idempotency_key UUID NOT NULL,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id,product_id) REFERENCES products(shop_id,id),
  UNIQUE(shop_id,idempotency_key)
);
CREATE INDEX inventory_movements_shop_created_idx ON inventory_movements(shop_id,created_at DESC);

CREATE TABLE sales_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  bill_no TEXT NOT NULL,
  customer_id UUID,
  subtotal NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
  discount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  total NUMERIC(12,2) NOT NULL CHECK (total > 0),
  amount_paid NUMERIC(12,2) NOT NULL CHECK (amount_paid >= 0),
  balance_due NUMERIC(12,2) NOT NULL CHECK (balance_due >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('Cash','UPI','Card','Bank','Other','Mixed','Credit')),
  status TEXT NOT NULL CHECK (status IN ('paid','partial','credit')),
  idempotency_key UUID NOT NULL,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id,customer_id) REFERENCES customers(shop_id,id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,bill_no),
  UNIQUE(shop_id,idempotency_key),
  CHECK (abs(total + discount - subtotal) < 0.011),
  CHECK (abs(total - amount_paid - balance_due) < 0.011)
);
CREATE INDEX sales_orders_shop_created_idx ON sales_orders(shop_id,created_at DESC);

CREATE TABLE sales_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  order_id UUID NOT NULL,
  product_id UUID NOT NULL,
  product_name TEXT NOT NULL,
  sku TEXT,
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  unit_cost NUMERIC(12,2) NOT NULL CHECK (unit_cost >= 0),
  line_total NUMERIC(12,2) NOT NULL CHECK (line_total >= 0),
  FOREIGN KEY (shop_id,order_id) REFERENCES sales_orders(shop_id,id) ON DELETE CASCADE,
  FOREIGN KEY (shop_id,product_id) REFERENCES products(shop_id,id)
);
CREATE INDEX sales_order_items_shop_product_idx ON sales_order_items(shop_id,product_id);

CREATE TABLE purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  supplier TEXT NOT NULL DEFAULT '' CHECK (length(supplier) <= 120),
  total_cost NUMERIC(12,2) NOT NULL CHECK (total_cost > 0),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  idempotency_key UUID NOT NULL,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,idempotency_key),
  UNIQUE(shop_id,id)
);
CREATE TABLE purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  purchase_id UUID NOT NULL,
  product_id UUID NOT NULL,
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(12,2) NOT NULL CHECK (unit_cost >= 0),
  line_total NUMERIC(12,2) NOT NULL CHECK (line_total >= 0),
  FOREIGN KEY (shop_id,purchase_id) REFERENCES purchases(shop_id,id) ON DELETE CASCADE,
  FOREIGN KEY (shop_id,product_id) REFERENCES products(shop_id,id)
);

CREATE TABLE expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (length(category) BETWEEN 1 AND 80),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0 AND amount <= 100000000),
  vendor TEXT NOT NULL DEFAULT '' CHECK (length(vendor) <= 120),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  payment_method TEXT NOT NULL DEFAULT 'Cash' CHECK (payment_method IN ('Cash','UPI','Card','Bank','Other')),
  idempotency_key UUID NOT NULL,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,idempotency_key)
);
CREATE INDEX expenses_shop_created_idx ON expenses(shop_id,created_at DESC);

DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['products','inventory_movements','sales_orders','sales_order_items','purchases','purchase_items','expenses'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (shop_id=app_current_shop() AND app_is_member(shop_id))',t||'_select',t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (shop_id=app_current_shop() AND app_is_member(shop_id))',t||'_insert',t);
  END LOOP;
END $$;
CREATE POLICY products_update ON products FOR UPDATE USING (shop_id=app_current_shop() AND app_is_member(shop_id)) WITH CHECK (shop_id=app_current_shop() AND app_is_member(shop_id));

GRANT SELECT, INSERT ON products TO dukaan_app;
GRANT UPDATE (name,sku,category,unit,cost_price,sell_price,stock_qty,reorder_level,is_active,updated_at) ON products TO dukaan_app;
GRANT SELECT, INSERT ON inventory_movements, sales_orders, sales_order_items, purchases, purchase_items, expenses TO dukaan_app;
GRANT SELECT ON products, inventory_movements, sales_orders, sales_order_items, purchases, purchase_items, expenses TO dukaan_app;

CREATE OR REPLACE FUNCTION notify_dukaan_ops_change() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('dukaan_changes', json_build_object('shopId',NEW.shop_id,'type',TG_TABLE_NAME||'.changed')::text);
  RETURN NEW;
END; $$;
CREATE TRIGGER products_notify AFTER INSERT OR UPDATE ON products FOR EACH ROW EXECUTE FUNCTION notify_dukaan_ops_change();
CREATE TRIGGER sales_orders_notify AFTER INSERT ON sales_orders FOR EACH ROW EXECUTE FUNCTION notify_dukaan_ops_change();
CREATE TRIGGER expenses_notify AFTER INSERT ON expenses FOR EACH ROW EXECUTE FUNCTION notify_dukaan_ops_change();

REVOKE ALL ON FUNCTION notify_dukaan_ops_change() FROM PUBLIC;
