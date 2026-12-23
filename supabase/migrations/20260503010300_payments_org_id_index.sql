-- Index for payments.org_id.

CREATE INDEX IF NOT EXISTS idx_payments_org
  ON public.payments(org_id)
  WHERE org_id IS NOT NULL;
