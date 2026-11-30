\set ON_ERROR_STOP on

-- Migration 008: Non-destructive compensating reversals for udhaar/payment ledger entries.
-- Preserves append-only financial history: original rows are never updated or deleted.

ALTER TABLE ledger_transactions
  ADD COLUMN IF NOT EXISTS reversed_transaction_id UUID,
  ADD COLUMN IF NOT EXISTS reversal_reason TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ledger_transactions_reversal_fk'
  ) THEN
    ALTER TABLE ledger_transactions
      ADD CONSTRAINT ledger_transactions_reversal_fk
      FOREIGN KEY (shop_id, reversed_transaction_id)
      REFERENCES ledger_transactions(shop_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ledger_transactions_no_self_reversal'
  ) THEN
    ALTER TABLE ledger_transactions
      ADD CONSTRAINT ledger_transactions_no_self_reversal
      CHECK (reversed_transaction_id IS NULL OR reversed_transaction_id <> id);
  END IF;
END $$;

-- Enforce at most one compensating reversal per original ledger transaction.
CREATE UNIQUE INDEX IF NOT EXISTS ledger_transactions_single_reversal_idx
  ON ledger_transactions(shop_id, reversed_transaction_id)
  WHERE reversed_transaction_id IS NOT NULL;
