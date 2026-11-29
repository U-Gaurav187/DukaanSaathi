-- Prevent blind resend when a worker lease expires after a provider request may have been accepted.
CREATE OR REPLACE FUNCTION claim_due_reminders(batch_size INTEGER DEFAULT 20)
RETURNS TABLE(reminder_id UUID, shop_id UUID, customer_id UUID, message TEXT, phone_encrypted TEXT, whatsapp_opt_in BOOLEAN, customer_name TEXT, balance NUMERIC, attempt_count INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET row_security = off AS $$
BEGIN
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
