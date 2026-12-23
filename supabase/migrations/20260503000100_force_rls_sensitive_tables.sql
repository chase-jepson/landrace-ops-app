-- Force row level security on organization_purchases. See ADR 0008.

ALTER TABLE public.organization_purchases FORCE ROW LEVEL SECURITY;
