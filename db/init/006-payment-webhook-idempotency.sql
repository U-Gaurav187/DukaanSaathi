-- Prevent webhook retries arriving before payment-link persistence from poisoning the event log.
ALTER TABLE razorpay_webhook_events ADD COLUMN IF NOT EXISTS provider_payment_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS razorpay_webhook_payment_unique
  ON razorpay_webhook_events(provider_payment_id) WHERE provider_payment_id IS NOT NULL;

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
REVOKE ALL ON FUNCTION apply_razorpay_paid_event(TEXT,TEXT,TEXT,BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION apply_razorpay_paid_event(TEXT,TEXT,TEXT,BIGINT) TO dukaan_webhook;
