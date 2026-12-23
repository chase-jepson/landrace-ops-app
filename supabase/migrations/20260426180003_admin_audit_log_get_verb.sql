-- Allow GET in the audit log, so that sensitive admin reads can be recorded.

BEGIN;

ALTER TABLE public.admin_audit_log
  DROP CONSTRAINT IF EXISTS admin_audit_log_verb_check;

ALTER TABLE public.admin_audit_log
  ADD CONSTRAINT admin_audit_log_verb_check
  CHECK (verb IN ('GET','POST','PATCH','PUT','DELETE','SYSTEM'));

COMMIT;
