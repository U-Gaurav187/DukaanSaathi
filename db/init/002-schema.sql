\set ON_ERROR_STOP on
GRANT USAGE ON SCHEMA public TO dukaan_app;

CREATE TABLE shops (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 100),
  owner_user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE shop_members (
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','manager','staff')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id, user_id)
);
CREATE INDEX shop_members_user_idx ON shop_members(user_id);

CREATE TABLE shop_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('manager','staff')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  accepted_by UUID,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  name_key TEXT NOT NULL,
  phone_encrypted TEXT,
  whatsapp_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id, name_key),
  UNIQUE(shop_id, id)
);
CREATE INDEX customers_shop_name_idx ON customers(shop_id, name_key);

CREATE TABLE ledger_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  customer_id UUID,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('sale','credit','payment')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0 AND amount <= 100000000),
  payment_method TEXT NOT NULL DEFAULT 'Cash' CHECK (payment_method IN ('Cash','UPI','Card','Bank','Other')),
  note TEXT NOT NULL DEFAULT '',
  idempotency_key UUID NOT NULL,
  client_created_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ledger_customer_fk FOREIGN KEY (shop_id, customer_id) REFERENCES customers(shop_id, id),
  UNIQUE(shop_id, idempotency_key),
  UNIQUE(shop_id, id)
);
CREATE INDEX ledger_shop_created_idx ON ledger_transactions(shop_id, created_at DESC, id DESC);
CREATE INDEX ledger_shop_customer_idx ON ledger_transactions(shop_id, customer_id, created_at DESC);

CREATE TABLE receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  transaction_id UUID NOT NULL,
  receipt_no TEXT NOT NULL,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id, receipt_no),
  UNIQUE(shop_id, transaction_id),
  FOREIGN KEY (shop_id, transaction_id) REFERENCES ledger_transactions(shop_id, id)
);

CREATE TABLE reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL,
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 1000),
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','blocked','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  claimed_at TIMESTAMPTZ,
  last_error TEXT,
  sent_at TIMESTAMPTZ,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id, customer_id) REFERENCES customers(shop_id, id)
);
CREATE INDEX reminders_due_idx ON reminders(status, scheduled_at) WHERE status='queued';

CREATE TABLE payment_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  provider_link_id TEXT NOT NULL UNIQUE,
  short_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','paid','cancelled','expired')),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ,
  FOREIGN KEY (shop_id, customer_id) REFERENCES customers(shop_id, id)
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  actor_user_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_shop_created_idx ON audit_logs(shop_id, created_at DESC);


CREATE OR REPLACE FUNCTION notify_dukaan_change() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('dukaan_changes', json_build_object('shopId', NEW.shop_id, 'type', TG_TABLE_NAME || '.inserted')::text);
  RETURN NEW;
END;
$$;
CREATE TRIGGER ledger_transactions_notify
AFTER INSERT ON ledger_transactions FOR EACH ROW EXECUTE FUNCTION notify_dukaan_change();

CREATE TABLE razorpay_webhook_events (
  event_id TEXT PRIMARY KEY,
  provider_payment_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX razorpay_webhook_payment_unique ON razorpay_webhook_events(provider_payment_id) WHERE provider_payment_id IS NOT NULL;

CREATE OR REPLACE FUNCTION app_current_user() RETURNS UUID
LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION app_current_shop() RETURNS UUID
LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.shop_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION app_is_member(target_shop UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp SET row_security = off AS $$
  SELECT EXISTS (SELECT 1 FROM shop_members WHERE shop_id = target_shop AND user_id = app_current_user())
$$;
CREATE OR REPLACE FUNCTION app_can_manage(target_shop UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp SET row_security = off AS $$
  SELECT EXISTS (SELECT 1 FROM shop_members WHERE shop_id = target_shop AND user_id = app_current_user() AND role IN ('owner','manager'))
$$;
CREATE OR REPLACE FUNCTION app_owns_shop(target_shop UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp SET row_security = off AS $$
  SELECT EXISTS (SELECT 1 FROM shops WHERE id = target_shop AND owner_user_id = app_current_user())
$$;

ALTER TABLE shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE shops FORCE ROW LEVEL SECURITY;
CREATE POLICY shops_select ON shops FOR SELECT USING (app_is_member(id) OR owner_user_id = app_current_user());
CREATE POLICY shops_insert ON shops FOR INSERT WITH CHECK (id = app_current_shop() AND owner_user_id = app_current_user());
CREATE POLICY shops_update ON shops FOR UPDATE USING (app_can_manage(id)) WITH CHECK (app_can_manage(id));

ALTER TABLE shop_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_members FORCE ROW LEVEL SECURITY;
CREATE POLICY members_select_self ON shop_members FOR SELECT USING (user_id = app_current_user());
CREATE POLICY members_insert_self_owner ON shop_members FOR INSERT WITH CHECK (
  user_id = app_current_user() AND shop_id = app_current_shop() AND role = 'owner' AND app_owns_shop(shop_id)
);

ALTER TABLE shop_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_invites FORCE ROW LEVEL SECURITY;
CREATE POLICY invites_select_managers ON shop_invites FOR SELECT USING (shop_id = app_current_shop() AND app_can_manage(shop_id));
CREATE POLICY invites_insert_managers ON shop_invites FOR INSERT WITH CHECK (shop_id = app_current_shop() AND app_can_manage(shop_id) AND created_by = app_current_user());

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
CREATE POLICY customers_select ON customers FOR SELECT USING (shop_id = app_current_shop() AND app_is_member(shop_id));
CREATE POLICY customers_insert ON customers FOR INSERT WITH CHECK (shop_id = app_current_shop() AND app_is_member(shop_id));
CREATE POLICY customers_update ON customers FOR UPDATE USING (shop_id = app_current_shop() AND app_is_member(shop_id)) WITH CHECK (shop_id = app_current_shop() AND app_is_member(shop_id));

ALTER TABLE ledger_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_transactions FORCE ROW LEVEL SECURITY;
CREATE POLICY ledger_select ON ledger_transactions FOR SELECT USING (shop_id = app_current_shop() AND app_is_member(shop_id));
CREATE POLICY ledger_insert ON ledger_transactions FOR INSERT WITH CHECK (shop_id = app_current_shop() AND app_is_member(shop_id));

ALTER TABLE receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY receipts_select ON receipts FOR SELECT USING (shop_id = app_current_shop() AND app_is_member(shop_id));
CREATE POLICY receipts_insert ON receipts FOR INSERT WITH CHECK (shop_id = app_current_shop() AND app_is_member(shop_id));

ALTER TABLE reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminders FORCE ROW LEVEL SECURITY;
CREATE POLICY reminders_select ON reminders FOR SELECT USING (shop_id = app_current_shop() AND app_is_member(shop_id));
CREATE POLICY reminders_insert ON reminders FOR INSERT WITH CHECK (shop_id = app_current_shop() AND app_is_member(shop_id));
CREATE POLICY reminders_update ON reminders FOR UPDATE USING (shop_id = app_current_shop() AND app_is_member(shop_id)) WITH CHECK (shop_id = app_current_shop() AND app_is_member(shop_id));

ALTER TABLE payment_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_links FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_links_select ON payment_links FOR SELECT USING (shop_id = app_current_shop() AND app_is_member(shop_id));
CREATE POLICY payment_links_insert ON payment_links FOR INSERT WITH CHECK (shop_id = app_current_shop() AND app_is_member(shop_id));

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_select_managers ON audit_logs FOR SELECT USING (shop_id = app_current_shop() AND app_can_manage(shop_id));
CREATE POLICY audit_insert_member ON audit_logs FOR INSERT WITH CHECK (shop_id = app_current_shop() AND app_is_member(shop_id) AND actor_user_id = app_current_user());

-- This function is intentionally privileged and narrowly scoped: it claims only due reminders.
CREATE OR REPLACE FUNCTION claim_due_reminders(batch_size INTEGER DEFAULT 20)
RETURNS TABLE(reminder_id UUID, shop_id UUID, customer_id UUID, message TEXT, phone_encrypted TEXT, whatsapp_opt_in BOOLEAN, customer_name TEXT, balance NUMERIC, attempt_count INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET row_security = off AS $$
BEGIN
  -- If a worker disappears after submitting a WhatsApp request, delivery is ambiguous:
  -- Meta may already have accepted it. Do not blindly resend and risk duplicate reminders.
  -- A stale lease is moved to failed/manual review and recorded in the audit trail.
  WITH stale AS (
    UPDATE reminders SET status='failed', claimed_at=NULL,
      last_error='Delivery outcome unknown after worker lease expired; verify with provider before retrying.'
    WHERE status='sending' AND claimed_at < now() - interval '2 minutes'
    RETURNING id,shop_id,created_by,attempts
  )
  INSERT INTO audit_logs(shop_id,actor_user_id,event_type,resource_type,resource_id,metadata)
  SELECT shop_id,created_by,'reminder.delivery_unknown','reminder',id,
    jsonb_build_object('attempts',attempts,'resolution','manual verification required')
  FROM stale;

  RETURN QUERY
  WITH due AS (
    SELECT r.id FROM reminders r
    WHERE r.status = 'queued' AND r.scheduled_at <= now()
    ORDER BY r.scheduled_at ASC
    FOR UPDATE SKIP LOCKED LIMIT GREATEST(1, LEAST(batch_size, 100))
  ), claimed AS (
    UPDATE reminders r SET status='sending', attempts=r.attempts+1, claimed_at=now()
    FROM due WHERE r.id=due.id
    RETURNING r.id, r.shop_id, r.customer_id, r.message, r.attempts
  )
  SELECT c.id, c.shop_id, c.customer_id, c.message, cu.phone_encrypted, cu.whatsapp_opt_in, cu.name,
         GREATEST(0, COALESCE(SUM(CASE WHEN t.entry_type='credit' THEN t.amount WHEN t.entry_type='payment' THEN -t.amount ELSE 0 END),0)),
         c.attempts
  FROM claimed c
  JOIN customers cu ON cu.id=c.customer_id AND cu.shop_id=c.shop_id
  LEFT JOIN ledger_transactions t ON t.customer_id=c.customer_id AND t.shop_id=c.shop_id
  GROUP BY c.id,c.shop_id,c.customer_id,c.message,cu.phone_encrypted,cu.whatsapp_opt_in,cu.name,c.attempts;
END;
$$;

CREATE OR REPLACE FUNCTION finish_reminder(target_id UUID, new_status TEXT, error_message TEXT DEFAULT NULL, retry_at TIMESTAMPTZ DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET row_security = off AS $$
DECLARE r reminders%ROWTYPE;
BEGIN
  IF new_status NOT IN ('sent','blocked','failed','queued') THEN RAISE EXCEPTION 'Invalid reminder status'; END IF;
  SELECT * INTO r FROM reminders WHERE id=target_id AND status='sending' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE reminders SET
    status = new_status,
    claimed_at = NULL,
    last_error = LEFT(error_message, 500),
    sent_at = CASE WHEN new_status='sent' THEN now() ELSE sent_at END,
    scheduled_at = CASE WHEN new_status='queued' AND retry_at IS NOT NULL THEN retry_at ELSE scheduled_at END
  WHERE id=target_id;
  IF new_status <> 'queued' THEN
    INSERT INTO audit_logs(shop_id,actor_user_id,event_type,resource_type,resource_id,metadata)
    VALUES(r.shop_id,r.created_by,'reminder.' || new_status,'reminder',r.id,
           jsonb_build_object('attempts',r.attempts,'error',LEFT(error_message,300)));
  END IF;
END;
$$;

-- Razorpay webhooks are signature-verified in the API before this privileged function runs.
CREATE OR REPLACE FUNCTION apply_razorpay_paid_event(
  target_event_id TEXT, target_link_id TEXT, target_payment_id TEXT, target_amount_paise BIGINT
) RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET row_security = off AS $$
DECLARE link payment_links%ROWTYPE;
DECLARE txid UUID;
DECLARE accepted_event TEXT;
BEGIN
  IF target_event_id IS NULL OR length(target_event_id) NOT BETWEEN 1 AND 200 OR
     target_link_id IS NULL OR target_payment_id IS NULL OR target_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Invalid payment event fields';
  END IF;
  -- Lock and resolve the internal payment link before recording the event. If Razorpay
  -- delivers the webhook before the app has persisted the link, raising rolls back so
  -- Razorpay can retry; a premature event row must never poison the retry.
  SELECT * INTO link FROM payment_links WHERE provider_link_id=target_link_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment link not found; retry after link persistence'; END IF;
  IF ROUND(link.amount * 100)::BIGINT <> target_amount_paise THEN RAISE EXCEPTION 'Payment amount mismatch'; END IF;
  INSERT INTO razorpay_webhook_events(event_id,provider_payment_id)
  VALUES (target_event_id,target_payment_id)
  ON CONFLICT DO NOTHING RETURNING event_id INTO accepted_event;
  IF accepted_event IS NULL THEN RETURN FALSE; END IF;
  IF link.status='paid' THEN RETURN FALSE; END IF;
  UPDATE payment_links SET status='paid', paid_at=now() WHERE id=link.id;
  txid := MD5(target_event_id)::UUID;
  INSERT INTO ledger_transactions(id, shop_id, customer_id, entry_type, amount, payment_method, note, idempotency_key)
  VALUES (txid, link.shop_id, link.customer_id, 'payment', link.amount, 'UPI', 'Razorpay payment received', txid)
  ON CONFLICT (shop_id, idempotency_key) DO NOTHING;
  INSERT INTO audit_logs(shop_id, actor_user_id, event_type, resource_type, resource_id, metadata)
  VALUES (link.shop_id, link.created_by, 'payment_link.paid', 'payment_link', link.id,
          jsonb_build_object('paymentId', target_payment_id, 'provider', 'razorpay'));
  RETURN TRUE;
END;
$$;


CREATE OR REPLACE FUNCTION accept_shop_invite(target_hash TEXT, target_user UUID, target_email TEXT)
RETURNS TABLE(accepted_shop_id UUID, accepted_role TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET row_security = off AS $$
DECLARE invite shop_invites%ROWTYPE;
BEGIN
  SELECT * INTO invite FROM shop_invites
  WHERE token_hash=target_hash AND accepted_at IS NULL AND expires_at > now()
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invite not found or expired'; END IF;
  IF target_user IS DISTINCT FROM app_current_user() THEN RAISE EXCEPTION 'Invite can only be accepted by the authenticated user'; END IF;
  IF lower(invite.email) <> lower(target_email) THEN RAISE EXCEPTION 'Invite email does not match signed-in account'; END IF;
  INSERT INTO shop_members(shop_id,user_id,role) VALUES(invite.shop_id,target_user,invite.role)
  ON CONFLICT(shop_id,user_id) DO NOTHING;
  UPDATE shop_invites SET accepted_at=now(),accepted_by=target_user WHERE id=invite.id;
  INSERT INTO audit_logs(shop_id,actor_user_id,event_type,resource_type,resource_id,metadata)
  VALUES(invite.shop_id,target_user,'shop.member.joined','shop_member',target_user,jsonb_build_object('role',invite.role));
  RETURN QUERY SELECT invite.shop_id, invite.role;
END;
$$;

-- Least-privilege table access for the normal application login. Mutation of reminders,
-- payment links, shop invitations and webhook/audit state is handled by narrowly scoped
-- SECURITY DEFINER functions rather than broad direct UPDATE grants.
GRANT SELECT, INSERT ON shops, shop_members, shop_invites, ledger_transactions, receipts, reminders, payment_links, audit_logs TO dukaan_app;
GRANT SELECT, INSERT, UPDATE ON customers TO dukaan_app;
REVOKE ALL ON FUNCTION app_current_user(), app_current_shop(), app_is_member(UUID), app_can_manage(UUID), app_owns_shop(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION claim_due_reminders(INTEGER), finish_reminder(UUID,TEXT,TEXT,TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION apply_razorpay_paid_event(TEXT,TEXT,TEXT,BIGINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION accept_shop_invite(TEXT,UUID,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_current_user(), app_current_shop(), app_is_member(UUID), app_can_manage(UUID), app_owns_shop(UUID) TO dukaan_app;
GRANT USAGE ON SCHEMA public TO dukaan_worker;
GRANT EXECUTE ON FUNCTION claim_due_reminders(INTEGER), finish_reminder(UUID,TEXT,TEXT,TIMESTAMPTZ) TO dukaan_worker;
GRANT EXECUTE ON FUNCTION accept_shop_invite(TEXT,UUID,TEXT) TO dukaan_app;
GRANT USAGE ON SCHEMA public TO dukaan_webhook;
GRANT EXECUTE ON FUNCTION apply_razorpay_paid_event(TEXT,TEXT,TEXT,BIGINT) TO dukaan_webhook;
