-- Merchant review state (pending / approved / rejected) kept separately from active/suspended.
ALTER TABLE public.merchants
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_round integer NOT NULL DEFAULT 0;
UPDATE public.merchants SET review_status = 'approved', reviewed_at = coalesce(reviewed_at, joined_at) WHERE approved AND review_status <> 'approved';
ALTER TABLE public.merchants DROP CONSTRAINT IF EXISTS merchants_review_status_check;
ALTER TABLE public.merchants ADD CONSTRAINT merchants_review_status_check CHECK (review_status IN ('pending','approved','rejected'));

-- One main store (Yosti Store) shown as the marketplace's main destination.
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS is_main boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS stores_one_main ON public.stores (is_main) WHERE is_main;

-- Log of approval / rejection emails; one row per merchant per review round prevents duplicates.
CREATE TABLE IF NOT EXISTS public.merchant_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id text NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('approved','rejected')),
  review_round integer NOT NULL,
  recipient text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','suppressed','failed','not_configured')),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, review_round)
);
GRANT SELECT, UPDATE ON public.merchant_notifications TO authenticated;
GRANT ALL ON public.merchant_notifications TO service_role;
ALTER TABLE public.merchant_notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins read merchant notifications" ON public.merchant_notifications FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "admins update merchant notifications" ON public.merchant_notifications FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Only administrators may change review fields or the main-store flag.
CREATE OR REPLACE FUNCTION public.guard_merchant_update()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'Merchant identity cannot be changed'; END IF;
  IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id
     AND NOT (OLD.owner_user_id IS NULL AND auth.uid() IS NULL) THEN
    RAISE EXCEPTION 'Merchant identity cannot be changed';
  END IF;
  IF (NEW.approved IS DISTINCT FROM OLD.approved OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.review_status IS DISTINCT FROM OLD.review_status OR NEW.review_round IS DISTINCT FROM OLD.review_round
      OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at)
     AND auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Only administrators may approve, reject or suspend merchants';
  END IF;
  IF NEW.status='active' AND NOT NEW.approved THEN RAISE EXCEPTION 'Approve the merchant first'; END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.guard_store_status()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.merchant_id IS DISTINCT FROM OLD.merchant_id THEN RAISE EXCEPTION 'Store ownership cannot be changed'; END IF;
  IF (NEW.status IS DISTINCT FROM OLD.status OR NEW.is_main IS DISTINCT FROM OLD.is_main)
     AND auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Only administrators may change store status';
  END IF;
  RETURN NEW;
END $function$;

-- Approve or reject a merchant application. Returns the new notification id, or NULL when
-- the merchant already had that decision (repeat submissions change nothing and send nothing).
CREATE OR REPLACE FUNCTION public.admin_review_merchant(_merchant_id text, _decision text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE m record; nid uuid; next_status public.account_status;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator access required'; END IF;
  IF _decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Invalid decision'; END IF;
  SELECT * INTO m FROM public.merchants WHERE id = _merchant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Merchant not found'; END IF;
  IF m.review_status = _decision THEN RETURN NULL; END IF;
  next_status := CASE WHEN _decision = 'approved' THEN 'active'::public.account_status ELSE 'suspended'::public.account_status END;
  UPDATE public.merchants SET review_status = _decision, reviewed_at = now(), review_round = m.review_round + 1,
    approved = (_decision = 'approved'), status = next_status WHERE id = _merchant_id;
  UPDATE public.stores SET status = next_status WHERE merchant_id = _merchant_id;
  INSERT INTO public.merchant_notifications(merchant_id, kind, review_round, recipient)
    VALUES (_merchant_id, _decision, m.review_round + 1, m.email) RETURNING id INTO nid;
  RETURN nid;
END $function$;
REVOKE ALL ON FUNCTION public.admin_review_merchant(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_merchant(text, text) TO authenticated;